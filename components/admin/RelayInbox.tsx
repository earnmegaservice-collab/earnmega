'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  MessageSquare,
  X,
  Search,
  Send,
  Sparkles,
  Check,
  CheckCheck,
  Users,
  RefreshCw,
  Download,
  Zap,
  ImagePlus,
  Edit3,
  ArrowLeft,
  Inbox,
  Loader2,
} from 'lucide-react';
import toast from 'react-hot-toast';
import { supabase } from '../../utils/supabase';
import {
  RELAY_GIFT_EXCUSE_CHIPS,
  RELAY_GIFT_NUDGE_CHIPS,
  detectUserAskingForGift,
} from '../../lib/living-community/giftStrategy';

interface RelayAccountInfo {
  id: string;
  username: string;
  full_name?: string;
  avatar_url?: string;
  country_code?: string;
  country_name?: string;
  country_flag?: string;
  city?: string;
  persona_seed_key?: string;
  is_online?: boolean;
  last_seen_at?: string;
}

interface RealUserInfo {
  id: string;
  username?: string;
  full_name?: string;
  avatar_url?: string;
  country_code?: string;
  country_name?: string;
  country_flag?: string;
  city?: string;
  age?: number | null;
}

interface UnifiedThread {
  key: string;
  relayId: string;
  userId: string;
  lastMessage: string;
  lastMessageAt: string;
  lastSenderIsRelay: boolean;
  unreadCount: number;
  relay: RelayAccountInfo;
  user: RealUserInfo;
}

interface PendingRelayRequest {
  id: string;
  sender_id: string;
  receiver_id: string;
  is_spark: boolean;
  created_at: string;
  sender: RealUserInfo;
  relay: RelayAccountInfo;
}

interface ThreadMessage {
  id: string;
  sender_id: string;
  receiver_id: string;
  content: string;
  created_at: string;
}

interface RosterStatus {
  realTotal?: number;
  aiTotal: number;
  aiReady: number;
  aiPendingPhotos: number;
  relayTotal: number;
  relayReady?: number;
  queuePending: number;
  queueFailed: number;
  speedMode?: 'natural' | 'fast_test';
  pulseState: {
    last_pulse_at?: string;
    last_request_sweep_at?: string;
    last_status_wave_at?: string;
    last_presence_at?: string;
    last_queue_run_at?: string;
  } | null;
  schemaReady?: boolean;
  schemaError?: string | null;
  serviceRoleConfigured?: boolean;
  groqConfigured: boolean;
  cloudflareAiConfigured?: boolean;
  dailyNeurons?: {
    day: string;
    estimatedNeurons: number;
    portraitsGenerated: number;
    textRequests: number;
    dailyFreeLimit: number;
    remainingNeurons: number;
  };
  magicHourConfigured: boolean;
  magicHourStatus?: {
    configured: boolean;
    ok: boolean;
    credits: number | null;
    detail: string;
  };
  helpBotTelemetry?: {
    totalQuestions: number;
    totalCoinsEarned: number;
  };
}

const DEFAULT_QUICK_REPLIES = [
  'Hey! How is your day going so far? 😊',
  'Haha I love that energy, tell me more!',
  'Sorry just saw this — what are you up to?',
  'Honestly same over here! Where are you texting from?',
];

const QUICK_REPLIES_STORAGE_KEY = 'horpal_relay_quick_replies_v1';

const PILL_COLORS = [
  'bg-amber-500/20 text-amber-300 border-amber-500/40',
  'bg-emerald-500/20 text-emerald-300 border-emerald-500/40',
  'bg-sky-500/20 text-sky-300 border-sky-500/40',
  'bg-rose-500/20 text-rose-300 border-rose-500/40',
  'bg-violet-500/20 text-violet-300 border-violet-500/40',
  'bg-orange-500/20 text-orange-300 border-orange-500/40',
  'bg-teal-500/20 text-teal-300 border-teal-500/40',
  'bg-pink-500/20 text-pink-300 border-pink-500/40',
];

function pillClassFor(id: string): string {
  let h = 0;
  for (let i = 0; i < id.length; i++) h = (h * 31 + id.charCodeAt(i)) >>> 0;
  return PILL_COLORS[h % PILL_COLORS.length];
}

function formatShortTime(iso?: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  const diffMin = Math.floor((Date.now() - d.getTime()) / 60000);
  if (diffMin < 1) return 'now';
  if (diffMin < 60) return `${diffMin}m`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h`;
  return d.toLocaleDateString([], { month: 'short', day: 'numeric' });
}

export default function RelayInbox() {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'messages' | 'requests' | 'roster'>('messages');
  const [threads, setThreads] = useState<UnifiedThread[]>([]);
  const [pendingRequests, setPendingRequests] = useState<PendingRelayRequest[]>([]);
  const [unreadTotal, setUnreadTotal] = useState(0);
  const [pendingCount, setPendingCount] = useState(0);
  const [migrationPending, setMigrationPending] = useState(false);
  const [loadingInbox, setLoadingInbox] = useState(false);

  const [search, setSearch] = useState('');
  const [unreadOnly, setUnreadOnly] = useState(false);

  const [activeThread, setActiveThread] = useState<UnifiedThread | null>(null);
  const [threadMessages, setThreadMessages] = useState<ThreadMessage[]>([]);
  const [loadingThread, setLoadingThread] = useState(false);
  const [replyText, setReplyText] = useState('');
  const [sendingReply, setSendingReply] = useState(false);
  const [draftingAi, setDraftingAi] = useState(false);
  const [busyReqId, setBusyReqId] = useState<string | null>(null);

  const [quickReplies, setQuickReplies] = useState<string[]>(DEFAULT_QUICK_REPLIES);
  const [editingQuick, setEditingQuick] = useState(false);

  // Admin Relay Pilot Controls (typing broadcast, online/offline toggle, react, private notes)
  const [adminNote, setAdminNote] = useState('');
  const [showNotes, setShowNotes] = useState(false);
  const [savingNote, setSavingNote] = useState(false);
  const [pilotBusy, setPilotBusy] = useState<string | null>(null);
  const [togglingSpeed, setTogglingSpeed] = useState(false);
  const lastTypingPingRef = useRef<number>(0);
  const typingStopTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [roster, setRoster] = useState<RosterStatus | null>(null);
  const [rosterBusy, setRosterBusy] = useState<string | null>(null);
  const [rosterLog, setRosterLog] = useState<string>('');
  const [photoProvider, setPhotoProvider] = useState<'auto' | 'cloudflare' | 'magic_hour'>('auto');
  const [photoQuotaNotice, setPhotoQuotaNotice] = useState<string | null>(null);
  const [rosterProgress, setRosterProgress] = useState<{
    label: string;
    current: number;
    total: number;
    created: number;
    updated: number;
    errors: number;
    neuronsUsed?: number;
    neuronsLimit?: number;
  } | null>(null);
  const stopLoopRef = useRef(false);

  const bottomRef = useRef<HTMLDivElement>(null);
  const [mounted, setMounted] = useState(false);
  const [viewportHeight, setViewportHeight] = useState<number | null>(null);

  useEffect(() => {
    setMounted(true);
  }, []);

  // Dynamically track mobile visualViewport height so opening the on-screen keyboard
  // shrinks the Relay Inbox drawer cleanly and NEVER hides the bottom Send composer bar.
  useEffect(() => {
    if (!open || typeof window === 'undefined' || !window.visualViewport) return;
    const vv = window.visualViewport;
    const syncViewport = () => {
      if (vv.height > 200) {
        setViewportHeight(Math.round(vv.height));
      }
    };
    syncViewport();
    vv.addEventListener('resize', syncViewport);
    return () => {
      vv.removeEventListener('resize', syncViewport);
      setViewportHeight(null);
    };
  }, [open]);

  useEffect(() => {
    try {
      const raw = localStorage.getItem(QUICK_REPLIES_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed) && parsed.length > 0) setQuickReplies(parsed.slice(0, 5));
      }
    } catch {
      /* ignore */
    }
  }, []);

  const getToken = useCallback(async () => {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token || '';
  }, []);

  const adminFetch = useCallback(
    async (url: string, init: RequestInit = {}) => {
      const token = await getToken();
      const res = await fetch(url, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init.headers || {}),
        },
      });
      return res;
    },
    [getToken]
  );

  const loadInbox = useCallback(
    async (selected?: UnifiedThread | null) => {
      setLoadingInbox(true);
      try {
        const qs =
          selected?.relayId && selected?.userId
            ? `?relayId=${encodeURIComponent(selected.relayId)}&userId=${encodeURIComponent(selected.userId)}`
            : '';
        const res = await adminFetch(`/api/admin/relay/inbox${qs}`);
        const data = await res.json();
        if (!res.ok) return;
        setMigrationPending(Boolean(data.migrationPending));
        setThreads(Array.isArray(data.threads) ? data.threads : []);
        setPendingRequests(Array.isArray(data.pendingRequests) ? data.pendingRequests : []);
        setUnreadTotal(Number(data.unreadTotal || 0));
        setPendingCount(Number(data.pendingCount || 0));
        if (selected && Array.isArray(data.messages)) {
          setThreadMessages(data.messages);
          if (typeof data.adminNote === 'string') setAdminNote(data.adminNote);
        }
      } catch {
        /* non-blocking */
      } finally {
        setLoadingInbox(false);
      }
    },
    [adminFetch]
  );

  const loadRoster = useCallback(async () => {
    try {
      const res = await adminFetch('/api/admin/relay/roster');
      const data = await res.json();
      if (res.ok && data.success) {
        setRoster(data);
      }
    } catch {
      /* ignore */
    }
  }, [adminFetch]);

  // Initial badge count load & periodic refresh (12s when open, 25s when collapsed)
  useEffect(() => {
    void loadInbox(null);
    const interval = setInterval(() => {
      void loadInbox(activeThread);
    }, open ? 12000 : 25000);
    return () => clearInterval(interval);
  }, [loadInbox, activeThread, open]);

  // Load roster when opening AI Roster tab
  useEffect(() => {
    if (open && tab === 'roster') {
      void loadRoster();
    }
  }, [open, tab, loadRoster]);

  // Live Supabase Realtime listener for incoming relay messages & [CONNECTION_REQUEST:...] rows
  useEffect(() => {
    const channel = supabase
      .channel('admin_relay_live')
      .on('broadcast', { event: 'relay_activity' }, () => {
        void loadInbox(activeThread);
      })
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'messages' },
        () => {
          void loadInbox(activeThread);
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [open, activeThread, loadInbox]);

  useEffect(() => {
    if (bottomRef.current) {
      bottomRef.current.scrollIntoView({ behavior: 'smooth' });
    }
  }, [threadMessages]);

  const sendRelayTyping = useCallback(
    (thread: UnifiedThread | null, isTyping: boolean) => {
      if (!thread) return;
      void adminFetch('/api/admin/relay/pilot', {
        method: 'POST',
        body: JSON.stringify({
          action: 'typing',
          relayId: thread.relayId,
          userId: thread.userId,
          isTyping,
        }),
      }).catch(() => {});
    },
    [adminFetch]
  );

  const handleReplyInputChange = (val: string) => {
    setReplyText(val);
    if (!activeThread) return;

    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }

    if (!val.trim()) {
      sendRelayTyping(activeThread, false);
      return;
    }

    const now = Date.now();
    if (now - lastTypingPingRef.current > 2800) {
      lastTypingPingRef.current = now;
      sendRelayTyping(activeThread, true);
    }

    typingStopTimerRef.current = setTimeout(() => {
      sendRelayTyping(activeThread, false);
    }, 3800);
  };

  const handleToggleRelayPresence = async () => {
    if (!activeThread || pilotBusy) return;
    const nextOnline = !Boolean(activeThread.relay?.is_online);
    setPilotBusy('presence');
    try {
      const res = await adminFetch('/api/admin/relay/pilot', {
        method: 'POST',
        body: JSON.stringify({
          action: 'presence',
          relayId: activeThread.relayId,
          isOnline: nextOnline,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Could not update presence');
        return;
      }
      setActiveThread((prev) =>
        prev ? { ...prev, relay: { ...prev.relay, is_online: nextOnline } } : prev
      );
      setThreads((prev) =>
        prev.map((t) =>
          t.relayId === activeThread.relayId
            ? { ...t, relay: { ...t.relay, is_online: nextOnline } }
            : t
        )
      );
      toast.success(
        nextOnline
          ? `🟢 @${activeThread.relay?.username} is now Online`
          : `⚫ @${activeThread.relay?.username} is now Offline`
      );
    } finally {
      setPilotBusy(null);
    }
  };

  const handleReactLatestUserMessage = async (emoji = '❤️') => {
    if (!activeThread || pilotBusy) return;
    const lastIncoming = [...threadMessages].reverse().find((m) => m.sender_id === activeThread.userId);
    if (!lastIncoming) {
      toast('No incoming message from this user to react to yet.');
      return;
    }
    setPilotBusy('react');
    try {
      const res = await adminFetch('/api/admin/relay/pilot', {
        method: 'POST',
        body: JSON.stringify({
          action: 'react',
          relayId: activeThread.relayId,
          userId: activeThread.userId,
          messageId: lastIncoming.id,
          emoji,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success(`Reacted ${emoji} as @${activeThread.relay?.username}`);
      } else {
        toast.error(data.error || 'Failed to react');
      }
    } finally {
      setPilotBusy(null);
    }
  };

  const handleSaveAdminNote = async () => {
    if (!activeThread || savingNote) return;
    setSavingNote(true);
    try {
      const res = await adminFetch('/api/admin/relay/pilot', {
        method: 'POST',
        body: JSON.stringify({
          action: 'save_note',
          userId: activeThread.userId,
          note: adminNote,
        }),
      });
      const data = await res.json();
      if (res.ok && data.success) {
        toast.success('Private Relay Note saved');
      } else {
        toast.error(data.error || 'Could not save note');
      }
    } finally {
      setSavingNote(false);
    }
  };

  const handleToggleSpeedMode = async (nextMode: 'natural' | 'fast_test') => {
    if (togglingSpeed) return;
    setTogglingSpeed(true);
    try {
      const res = await adminFetch('/api/admin/relay/settings', {
        method: 'POST',
        body: JSON.stringify({ speed_mode: nextMode }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Failed to update speed mode');
        return;
      }
      setRoster((prev) => (prev ? { ...prev, speedMode: nextMode } : prev));
      toast.success(
        nextMode === 'fast_test'
          ? '⚡ Fast Test Mode ON — AI accepts in 15–45s & replies in 8–20s'
          : '🌿 Natural Human Mode ON — realistic 3–30m timing'
      );
    } finally {
      setTogglingSpeed(false);
    }
  };

  const handleOpenThread = async (t: UnifiedThread) => {
    setActiveThread(t);
    setAdminNote('');
    setLoadingThread(true);
    try {
      const res = await adminFetch(
        `/api/admin/relay/inbox?relayId=${encodeURIComponent(t.relayId)}&userId=${encodeURIComponent(t.userId)}`
      );
      const data = await res.json();
      if (res.ok) {
        setThreadMessages(Array.isArray(data.messages) ? data.messages : []);
        setThreads(Array.isArray(data.threads) ? data.threads : []);
        setUnreadTotal(Number(data.unreadTotal || 0));
        if (typeof data.adminNote === 'string') setAdminNote(data.adminNote);
      }
    } finally {
      setLoadingThread(false);
    }
  };

  const handleSendReply = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!activeThread || !replyText.trim() || sendingReply) return;
    if (typingStopTimerRef.current) {
      clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = null;
    }
    const targetThread = activeThread;
    setSendingReply(true);
    try {
      const text = replyText.trim();
      const res = await adminFetch('/api/admin/relay/reply', {
        method: 'POST',
        body: JSON.stringify({
          relayId: targetThread.relayId,
          userId: targetThread.userId,
          content: text,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.success) {
        toast.error(data?.error || `Failed to send reply (HTTP ${res.status})`);
        return;
      }
      setReplyText('');
      sendRelayTyping(targetThread, false);
      if (data.message?.id) {
        setThreadMessages((prev) =>
          prev.some((m) => m.id === data.message.id) ? prev : [...prev, data.message]
        );
      }
      setActiveThread((prev) =>
        prev ? { ...prev, relay: { ...prev.relay, is_online: true } } : prev
      );
      void loadInbox(targetThread);
    } catch (err: any) {
      toast.error(err?.message || 'Send failed — please check connection and retry.');
    } finally {
      setSendingReply(false);
    }
  };

  const handleDraftWithAi = async (mode: 'normal' | 'gift_nudge' | 'gift_excuse' = 'normal') => {
    if (!activeThread || draftingAi) return;
    setDraftingAi(true);
    try {
      const res = await adminFetch('/api/admin/relay/draft', {
        method: 'POST',
        body: JSON.stringify({
          relayId: activeThread.relayId,
          userId: activeThread.userId,
          mode,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Could not generate draft');
        return;
      }
      setReplyText(String(data.draft || ''));
      toast.success(
        mode === 'gift_excuse'
          ? 'Playful excuse draft ready — review & send!'
          : mode === 'gift_nudge'
          ? 'Natural gift nudge draft ready — review & send!'
          : 'Draft ready — review & edit before sending.'
      );
    } catch (err: any) {
      toast.error(err?.message || 'Draft failed');
    } finally {
      setDraftingAi(false);
    }
  };

  const handleRequestAction = async (
    action: 'accept' | 'decline' | 'accept_all',
    reqItem?: PendingRelayRequest
  ) => {
    setBusyReqId(action === 'accept_all' ? 'ALL' : reqItem?.id || null);
    try {
      const res = await adminFetch('/api/admin/relay/request', {
        method: 'POST',
        body: JSON.stringify(
          action === 'accept_all'
            ? { action: 'accept_all' }
            : {
                action,
                requestId: reqItem?.id,
                relayId: reqItem?.receiver_id,
                requesterId: reqItem?.sender_id,
              }
        ),
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        toast.error(data.error || 'Action failed');
        return;
      }
      toast.success(
        action === 'accept_all'
          ? `Accepted ${data.accepted || 0} request(s)`
          : action === 'accept'
          ? 'Request accepted!'
          : 'Request declined'
      );
      await loadInbox(activeThread);
    } finally {
      setBusyReqId(null);
    }
  };

  const handleRosterAction = async (actionKey: string) => {
    setRosterBusy(actionKey);
    setRosterLog('');
    stopLoopRef.current = false;
    try {
      if (actionKey === 'photos' || actionKey === 'photos_cf_free') {
        const effectiveProvider = actionKey === 'photos_cf_free' ? 'cloudflare' : photoProvider;
        setPhotoQuotaNotice(null);
        let initialPending = Math.max(1, roster?.aiPendingPhotos ?? 438);
        let generatedSum = 0;
        let failedSum = 0;
        let neuronsUsed = roster?.dailyNeurons?.estimatedNeurons || 0;
        let neuronsLimit = roster?.dailyNeurons?.dailyFreeLimit || 10000;
        let lastBatchData: any = null;

        setRosterProgress({
          label:
            effectiveProvider === 'magic_hour'
              ? 'Generating Portraits (Magic Hour)'
              : 'Generating Portraits Free (Cloudflare FLUX.1)',
          current: 0,
          total: initialPending,
          created: 0,
          updated: 0,
          errors: 0,
          neuronsUsed,
          neuronsLimit,
        });

        for (let loop = 0; loop < 140; loop++) {
          if (stopLoopRef.current) {
            toast('Portrait generation paused by admin.', { icon: '⏸️' });
            break;
          }
          const res = await adminFetch('/api/admin/generate-persona-photos', {
            method: 'POST',
            body: JSON.stringify({
              action: 'generate',
              provider: effectiveProvider,
              limit: effectiveProvider === 'magic_hour' ? 3 : 4,
            }),
          });
          const data = await res.json().catch(() => ({}));
          lastBatchData = data;
          if (!res.ok || !data?.success) {
            toast.error(data?.error || `Batch error (HTTP ${res.status})`);
            break;
          }
          const batchOk = Number(data.succeeded || 0);
          const batchErr = Number(data.failed || 0);
          const remainingNow = Number(data.remaining ?? 0);
          generatedSum += batchOk;
          failedSum += batchErr;
          if (data.dailyNeurons) {
            neuronsUsed = Number(data.dailyNeurons.estimatedNeurons || neuronsUsed);
            neuronsLimit = Number(data.dailyNeurons.dailyFreeLimit || 10000);
          }
          const totalTracked = Math.max(initialPending, generatedSum + remainingNow);
          initialPending = totalTracked;
          setRosterProgress({
            label:
              effectiveProvider === 'magic_hour'
                ? 'Generating Portraits (Magic Hour)'
                : 'Generating Portraits Free (Cloudflare FLUX.1)',
            current: generatedSum,
            total: totalTracked,
            created: generatedSum,
            updated: 0,
            errors: failedSum,
            neuronsUsed,
            neuronsLimit,
          });
          setRosterLog(JSON.stringify(data, null, 2));

          if (data.stoppedReason === 'all_ready' || remainingNow <= 0) {
            toast.success('🎉 All 450 AI Persona portraits are now ready and live!');
            break;
          }
          if (data.stoppedReason === 'daily_quota_reached') {
            const msg =
              data.friendlyMessage ||
              'Daily free quota reached (~200 portraits done today!) — tap Resume after 00:00 UTC to finish the rest for $0!';
            setPhotoQuotaNotice(msg);
            toast(msg, { icon: '🌙', duration: 7000 });
            break;
          }
          if (data.stoppedReason === 'missing_cloudflare_credentials' || data.stoppedReason === 'missing_api_key' || data.stoppedReason === 'insufficient_credits') {
            const msg = data.friendlyMessage || data.error || data.stoppedReason;
            setPhotoQuotaNotice(msg);
            toast.error(msg);
            break;
          }
          if (batchOk === 0 && batchErr > 0) {
            toast.error('Batch produced errors — pausing so you can review logs.');
            break;
          }
        }

        if (generatedSum > 0 && lastBatchData?.stoppedReason !== 'daily_quota_reached') {
          toast.success(`Generated ${generatedSum} portrait(s)! ${lastBatchData?.remaining ?? 0} remaining.`);
        }
        await loadRoster();
      } else if (actionKey === 'sync_bucket') {
        const res = await adminFetch('/api/admin/generate-persona-photos', {
          method: 'POST',
          body: JSON.stringify({ action: 'sync_bucket' }),
        });
        const data = await res.json().catch(() => ({}));
        setRosterLog(JSON.stringify(data, null, 2));
        if (res.ok && data?.success) {
          toast.success(data.message || `Synced ${data.linked || 0} bucket photo(s).`);
          await loadRoster();
        } else {
          toast.error(data?.error || 'Could not sync bucket photos.');
        }
      } else if (actionKey === 'pulse') {
        const res = await adminFetch('/api/admin/relay/pulse', { method: 'POST' });
        const data = await res.json();
        setRosterLog(JSON.stringify(data, null, 2));
        toast.success('Community pulse executed!');
      } else if (actionKey === 'seed_ai_all' || actionKey === 'seed_relay_all') {
        const kind = actionKey === 'seed_ai_all' ? 'groq_ai' : 'admin_relay';
        const total = kind === 'groq_ai' ? 450 : 100;
        const batchSize = 6;
        let createdSum = 0;
        let updatedSum = 0;
        let errorSum = 0;
        const sampleErrors: any[] = [];

        setRosterProgress({
          label: kind === 'groq_ai' ? 'Seeding 450 AI Personas' : 'Seeding 100 Relay Accounts',
          current: 0,
          total,
          created: 0,
          updated: 0,
          errors: 0,
        });

        for (let offset = 0; offset < total; offset += batchSize) {
          if (stopLoopRef.current) {
            toast('Seeding paused by admin.', { icon: '⏸️' });
            break;
          }
          let res: Response | null = null;
          let data: any = {};
          let attemptOk = false;

          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              res = await adminFetch('/api/admin/relay/seed', {
                method: 'POST',
                body: JSON.stringify({ kind, offset, limit: batchSize }),
              });
              data = await res.json().catch(() => ({}));
              if (res.ok && data?.success) {
                attemptOk = true;
                break;
              }
              if (attempt === 0 && (res.status === 502 || res.status === 503 || res.status === 504)) {
                await new Promise((r) => setTimeout(r, 900));
                continue;
              }
              break;
            } catch (fetchErr: any) {
              if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 900));
                continue;
              }
              data = { error: fetchErr?.message || 'Network timeout' };
            }
          }

          if (!attemptOk) {
            const errMsg = data?.error || `HTTP ${res?.status || 'ERR'}`;
            sampleErrors.push({ offset, error: errMsg });
            errorSum += 1;
            setRosterLog(JSON.stringify({ stoppedAtOffset: offset, error: errMsg }, null, 2));
            toast.error(`Stopped at ${offset}/${total}: ${errMsg}`);
            break;
          }
          createdSum += Number(data.created || 0);
          updatedSum += Number(data.updated || 0);
          const errs = Array.isArray(data.errors) ? data.errors : [];
          errorSum += errs.length;
          if (errs.length > 0 && sampleErrors.length < 10) {
            sampleErrors.push(...errs.slice(0, 10 - sampleErrors.length));
          }
          setRosterProgress({
            label: kind === 'groq_ai' ? 'Seeding 450 AI Personas' : 'Seeding 100 Relay Accounts',
            current: Math.min(total, offset + batchSize),
            total,
            created: createdSum,
            updated: updatedSum,
            errors: errorSum,
          });
        }

        setRosterLog(
          JSON.stringify(
            { kind, created: createdSum, updated: updatedSum, errors: errorSum, sampleErrors },
            null,
            2
          )
        );
        if (errorSum === 0 && !stopLoopRef.current) {
          toast.success(
            `All ${total} ${kind === 'groq_ai' ? 'AI Personas' : 'Relay Accounts'} seeded (${createdSum} new, ${updatedSum} updated)!`
          );
        } else if (errorSum > 0) {
          toast.error(`Finished with ${errorSum} error(s). Check diagnostic log below.`);
        }
      } else if (actionKey === 'export_csv') {
        const res = await adminFetch('/api/admin/relay/roster?export=active_users');
        if (!res.ok) {
          toast.error('Export failed');
          return;
        }
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `horpal-active-users-${new Date().toISOString().slice(0, 10)}.csv`;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(url);
        toast.success('Exported real active users CSV');
      }
      await loadRoster();
    } catch (err: any) {
      toast.error(err?.message || 'Action failed');
    } finally {
      setRosterBusy(null);
    }
  };

  const filteredThreads = useMemo(() => {
    const q = search.trim().toLowerCase();
    return threads.filter((t) => {
      if (unreadOnly && t.unreadCount <= 0) return false;
      if (!q) return true;
      return (
        String(t.user?.full_name || '').toLowerCase().includes(q) ||
        String(t.user?.username || '').toLowerCase().includes(q) ||
        String(t.relay?.username || '').toLowerCase().includes(q) ||
        String(t.relay?.full_name || '').toLowerCase().includes(q) ||
        String(t.lastMessage || '').toLowerCase().includes(q)
      );
    });
  }, [threads, search, unreadOnly]);

  const badgeCount = unreadTotal + pendingCount;

  const saveQuickReply = (idx: number, val: string) => {
    setQuickReplies((prev) => {
      const next = [...prev];
      next[idx] = val;
      try {
        localStorage.setItem(QUICK_REPLIES_STORAGE_KEY, JSON.stringify(next));
      } catch {
        /* ignore */
      }
      return next;
    });
  };

  return (
    <>
      {/* Compact isolated floating corner badge with live red unread/pending badge */}
      <button
        type="button"
        onClick={() => {
          setOpen(true);
          if (pendingCount > 0 && unreadTotal === 0) setTab('requests');
          void loadInbox(activeThread);
        }}
        className={`fixed bottom-5 right-5 z-[90] flex items-center gap-2 px-4 py-3 rounded-full bg-[#121218]/95 hover:bg-[#1a1a24] border text-white shadow-[0_12px_40px_rgba(0,0,0,0.65)] backdrop-blur-xl transition active:scale-95 ${
          badgeCount > 0 ? 'border-rose-500/70 shadow-rose-500/20' : 'border-amber-500/45'
        }`}
      >
        <MessageSquare className={`w-4 h-4 ${badgeCount > 0 ? 'text-rose-400' : 'text-amber-400'}`} />
        <span className="text-xs font-black tracking-wide">
          Relay Inbox{badgeCount > 0 ? ` (${badgeCount})` : ''}
        </span>
        {badgeCount > 0 && (
          <span className="px-2 py-0.5 rounded-full bg-rose-500 text-white text-[10px] font-black animate-pulse">
            {badgeCount}
          </span>
        )}
      </button>

      {/* Isolated collapsible slide-over drawer (portaled to body for bulletproof mobile keyboard & fixed layout) */}
      {open &&
        mounted &&
        createPortal(
          <div
            className="fixed inset-0 z-[120] flex justify-end bg-black/70 backdrop-blur-sm h-[100dvh] max-h-[100dvh]"
            style={
              viewportHeight
                ? { height: `${viewportHeight}px`, maxHeight: `${viewportHeight}px` }
                : undefined
            }
          >
            <div className="relative w-full max-w-5xl h-full max-h-full bg-[#0B0D14] border-l border-white/10 shadow-2xl flex flex-col overflow-hidden text-white">
              {/* Drawer Header */}
              <div className="shrink-0 flex items-center justify-between px-3.5 sm:px-4 py-2.5 sm:py-3 border-b border-white/10 bg-[#101018]">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className="w-8 h-8 rounded-lg bg-amber-500/15 border border-amber-500/40 flex items-center justify-center shrink-0">
                    <Inbox className="w-4 h-4 text-amber-400" />
                  </div>
                  <div className="min-w-0">
                    <h2 className="text-sm font-black tracking-tight truncate">
                      Unified Relay Inbox
                    </h2>
                    <p className="text-[10px] text-gray-400 truncate">
                      All 100 colour-avatar accounts · Zero auto-reply · Live typing pilot
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      void loadInbox(activeThread);
                      if (tab === 'roster') void loadRoster();
                    }}
                    className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 cursor-pointer"
                    title="Refresh"
                  >
                    <RefreshCw className={`w-4 h-4 ${loadingInbox ? 'animate-spin' : ''}`} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeThread) sendRelayTyping(activeThread, false);
                      setOpen(false);
                    }}
                    className="p-2 rounded-lg bg-white/5 hover:bg-white/10 text-gray-300 cursor-pointer"
                    title="Close"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Sub-tabs */}
              <div className="shrink-0 flex items-center gap-1.5 px-3 sm:px-4 py-2 border-b border-white/10 bg-[#0D0D14] overflow-x-auto">
                <button
                  type="button"
                  onClick={() => setTab('messages')}
                  className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
                    tab === 'messages'
                      ? 'bg-amber-400 text-black'
                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  All Messages
                  {unreadTotal > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px]">
                      {unreadTotal}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('requests')}
                  className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
                    tab === 'requests'
                      ? 'bg-amber-400 text-black'
                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  Pending Requests
                  {pendingCount > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full bg-rose-500 text-white text-[10px]">
                      {pendingCount}
                    </span>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setTab('roster')}
                  className={`shrink-0 px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition cursor-pointer ${
                    tab === 'roster'
                      ? 'bg-purple-500 text-white'
                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  <Users className="w-3.5 h-3.5" />
                  AI Roster Status
                </button>
              </div>

              {migrationPending && (
                <div className="shrink-0 mx-4 mt-3 p-3 rounded-xl bg-amber-500/15 border border-amber-400/40 text-xs text-amber-200">
                  Run <code>supabase/migrations/20261224_living_community_engine.sql</code> in Supabase SQL Editor to activate Relay &amp; Persona accounts.
                </div>
              )}

              {/* TAB 1: UNIFIED MESSAGES */}
              {tab === 'messages' && (
                <div className="flex-1 min-h-0 min-w-0 flex overflow-hidden">
                  {/* Conversation list */}
                  <div
                    className={`${
                      activeThread ? 'hidden md:flex' : 'flex'
                    } w-full md:w-[360px] min-h-0 flex-col border-r border-white/10 bg-[#0B0B11]`}
                  >
                    <div className="shrink-0 p-3 space-y-2 border-b border-white/5">
                    <div className="relative">
                      <Search className="w-3.5 h-3.5 text-gray-500 absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="text"
                        value={search}
                        onChange={(e) => setSearch(e.target.value)}
                        placeholder="Search user or @relay account..."
                        className="w-full bg-[#14141D] border border-white/10 rounded-lg pl-8 pr-3 py-2 text-xs text-white outline-none focus:border-amber-400"
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <label className="flex items-center gap-1.5 text-gray-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={unreadOnly}
                          onChange={(e) => setUnreadOnly(e.target.checked)}
                          className="accent-amber-400"
                        />
                        Unread only
                      </label>
                      <span className="text-gray-500">{filteredThreads.length} chats</span>
                    </div>
                  </div>
                  <div className="flex-1 overflow-y-auto divide-y divide-white/5">
                    {filteredThreads.length === 0 ? (
                      <div className="p-8 text-center text-xs text-gray-500">
                        No relay conversations match right now.
                      </div>
                    ) : (
                      filteredThreads.map((t) => {
                        const selected = activeThread?.key === t.key;
                        return (
                          <button
                            key={t.key}
                            type="button"
                            onClick={() => void handleOpenThread(t)}
                            className={`w-full text-left p-3 flex items-start gap-3 transition ${
                              selected ? 'bg-amber-500/10' : 'hover:bg-white/5'
                            }`}
                          >
                            <div className="relative shrink-0">
                              {t.user?.avatar_url ? (
                                <img
                                  src={t.user.avatar_url}
                                  alt={t.user.username || 'User'}
                                  className="w-10 h-10 rounded-full object-cover border border-white/10"
                                />
                              ) : (
                                <div className="w-10 h-10 rounded-full bg-white/10 flex items-center justify-center text-xs font-black">
                                  {(t.user?.username || 'U').slice(0, 2).toUpperCase()}
                                </div>
                              )}
                              {t.unreadCount > 0 && (
                                <span className="absolute -top-0.5 -right-0.5 w-3 h-3 rounded-full bg-rose-500 border-2 border-[#0B0B11]" />
                              )}
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold truncate">
                                  {t.user?.full_name || t.user?.username || 'Member'}{' '}
                                  {t.user?.country_flag || ''}
                                </span>
                                <span className="text-[10px] text-gray-500 shrink-0">
                                  {formatShortTime(t.lastMessageAt)}
                                </span>
                              </div>
                              <div className="mt-1 flex items-center gap-1.5">
                                <span className="text-[10px] text-gray-500">↔</span>
                                <span
                                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-bold ${pillClassFor(
                                    t.relayId
                                  )}`}
                                >
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      t.relay?.is_online ? 'bg-emerald-400' : 'bg-gray-500'
                                    }`}
                                  />
                                  {t.relay?.full_name || `@${t.relay?.username}`} · {t.relay?.country_code || 'GL'}
                                </span>
                              </div>
                              <p className="mt-1 text-[11px] text-gray-400 truncate">
                                {t.lastSenderIsRelay ? 'You: ' : ''}
                                {t.lastMessage}
                              </p>
                            </div>
                          </button>
                        );
                      })
                    )}
                  </div>
                </div>

                {/* Thread reply panel */}
                <div
                  className={`${
                    activeThread ? 'flex' : 'hidden md:flex'
                  } flex-1 min-h-0 min-w-0 w-full flex-col bg-[#0B0D14] overflow-hidden`}
                >
                  {!activeThread ? (
                    <div className="flex-1 flex flex-col items-center justify-center text-gray-500 text-xs p-8 text-center">
                      <MessageSquare className="w-8 h-8 mb-3 opacity-30" />
                      Select a conversation to reply directly as that colour-avatar account.
                    </div>
                  ) : (
                    <>
                      <div className="shrink-0 flex flex-wrap items-center justify-between gap-2 px-3 sm:px-4 py-2.5 sm:py-3 border-b border-white/10 bg-[#101018]">
                        <div className="flex items-center gap-2.5 min-w-0">
                          <button
                            type="button"
                            onClick={() => {
                              sendRelayTyping(activeThread, false);
                              setActiveThread(null);
                            }}
                            className="md:hidden p-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-200 shrink-0 cursor-pointer"
                            aria-label="Back to chats"
                          >
                            <ArrowLeft className="w-4 h-4" />
                          </button>
                          {activeThread.user?.avatar_url ? (
                            <img
                              src={activeThread.user.avatar_url}
                              alt=""
                              className="w-9 h-9 rounded-full object-cover border border-white/10 shrink-0"
                            />
                          ) : (
                            <div className="w-9 h-9 rounded-full bg-white/10 flex items-center justify-center text-xs font-black shrink-0">
                              {(activeThread.user?.username || 'U').slice(0, 2).toUpperCase()}
                            </div>
                          )}
                          <div className="min-w-0">
                            <div className="text-xs font-black truncate">
                              {activeThread.user?.full_name || activeThread.user?.username}{' '}
                              {activeThread.user?.country_flag || ''}
                              {activeThread.user?.age ? ` · ${activeThread.user.age}` : ''}
                            </div>
                            <div className="text-[10px] text-gray-400 truncate flex items-center gap-1.5">
                              <span>Piloting</span>
                              <span
                                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border font-bold ${pillClassFor(
                                  activeThread.relayId
                                )}`}
                              >
                                {activeThread.relay?.full_name || `@${activeThread.relay?.username}`}
                              </span>
                            </div>
                          </div>
                        </div>

                        {/* Quick Relay Pilot Pills */}
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <button
                            type="button"
                            disabled={pilotBusy === 'presence'}
                            onClick={() => void handleToggleRelayPresence()}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition cursor-pointer ${
                              activeThread.relay?.is_online
                                ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300 hover:bg-emerald-500/30'
                                : 'bg-white/5 border-white/15 text-gray-300 hover:bg-white/10'
                            }`}
                          >
                            {activeThread.relay?.is_online ? '🟢 Set Offline' : '⚫ Set Relay Online'}
                          </button>
                          <button
                            type="button"
                            disabled={pilotBusy === 'react'}
                            onClick={() => void handleReactLatestUserMessage('❤️')}
                            className="px-2.5 py-1 rounded-full text-[10px] font-black bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/40 text-rose-200 transition cursor-pointer"
                            title="React ❤️ to latest incoming message"
                          >
                            ❤️ React
                          </button>
                          <button
                            type="button"
                            onClick={() => setShowNotes((v) => !v)}
                            className={`px-2.5 py-1 rounded-full text-[10px] font-black border transition cursor-pointer ${
                              showNotes || adminNote.trim()
                                ? 'bg-amber-500/20 border-amber-400/50 text-amber-200'
                                : 'bg-white/5 border-white/15 text-gray-300 hover:bg-white/10'
                            }`}
                          >
                            📝 Notes
                          </button>
                        </div>
                      </div>

                      {/* Private Admin Relay Notes Drawer */}
                      {showNotes && (
                        <div className="shrink-0 px-3 sm:px-4 py-2.5 border-b border-amber-500/25 bg-amber-950/20 flex items-center gap-2">
                          <input
                            type="text"
                            value={adminNote}
                            onChange={(e) => setAdminNote(e.target.value)}
                            placeholder="Private admin note about this user (never visible to user)..."
                            className="flex-1 min-w-0 bg-black/50 border border-amber-500/30 rounded-lg px-2.5 py-1.5 text-xs text-white outline-none focus:border-amber-400"
                          />
                          <button
                            type="button"
                            disabled={savingNote}
                            onClick={() => void handleSaveAdminNote()}
                            className="px-3 py-1.5 rounded-lg bg-amber-400 hover:bg-amber-300 text-black text-[11px] font-black shrink-0 disabled:opacity-50 cursor-pointer"
                          >
                            {savingNote ? 'Saving...' : 'Save Note'}
                          </button>
                        </div>
                      )}

                      {/* Scrollable Chat Thread Body */}
                      <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain touch-pan-y p-3 sm:p-4 space-y-2.5">
                        {loadingThread ? (
                          <div className="text-center text-xs text-gray-500 py-8">Loading thread...</div>
                        ) : threadMessages.length === 0 ? (
                          <div className="text-center text-xs text-gray-500 py-8">No messages yet. Say hi as {activeThread.relay?.full_name || `@${activeThread.relay?.username}`}!</div>
                        ) : (
                          threadMessages.map((m) => {
                            const isRelay = m.sender_id === activeThread.relayId;
                            return (
                              <div
                                key={m.id}
                                className={`flex ${isRelay ? 'justify-end' : 'justify-start'}`}
                              >
                                <div
                                  className={`max-w-[82%] sm:max-w-[78%] rounded-2xl px-3.5 py-2 text-xs leading-relaxed break-words ${
                                    isRelay
                                      ? 'bg-amber-500 text-black font-medium rounded-tr-sm'
                                      : 'bg-white/10 text-gray-100 rounded-tl-sm'
                                  }`}
                                >
                                  <div>
                                    {m.content.startsWith('[GIFT:')
                                      ? m.content.replace(/^\[GIFT:[^\]]+\]\s*/, '🎁 ')
                                      : m.content}
                                  </div>
                                  <div
                                    className={`text-[9px] mt-1 ${
                                      isRelay ? 'text-black/60' : 'text-gray-400'
                                    }`}
                                  >
                                    {new Date(m.created_at).toLocaleTimeString([], {
                                      hour: '2-digit',
                                      minute: '2-digit',
                                    })}
                                  </div>
                                </div>
                              </div>
                            );
                          })
                        )}
                        <div ref={bottomRef} />
                      </div>

                      {/* Sticky Mobile-Proof Bottom Composer Bar (always visible above soft keyboard) */}
                      <div className="shrink-0 sticky bottom-0 z-30 border-t border-white/10 bg-[#111420] px-2.5 sm:px-3 pt-2 pb-[max(0.65rem,env(safe-area-inset-bottom))] space-y-2 w-full">
                        {/* Module 9: Smart Gift-Ask Detection Alert + 1-Click Excuse / Nudge Chips */}
                        {(() => {
                          const lastIncoming = [...threadMessages]
                            .reverse()
                            .find((m) => m.sender_id !== activeThread.relayId);
                          const askedForGift = lastIncoming
                            ? detectUserAskingForGift(lastIncoming.content)
                            : false;
                          return (
                            <div className="space-y-1.5">
                              {askedForGift && (
                                <div className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-amber-500/15 border border-amber-400/40 text-[10px] text-amber-200 font-bold">
                                  <span>
                                    🛡️ User asked for a gift — Ask-Only Rule: use a playful excuse!
                                  </span>
                                  <button
                                    type="button"
                                    disabled={draftingAi}
                                    onClick={() => void handleDraftWithAi('gift_excuse')}
                                    className="shrink-0 px-2 py-0.5 rounded-md bg-amber-400 text-black font-black hover:bg-amber-300 cursor-pointer"
                                  >
                                    AI Excuse
                                  </button>
                                </div>
                              )}
                              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
                                <span className="shrink-0 text-[9px] font-black uppercase tracking-wider text-rose-300/90 px-1">
                                  🎭 Excuses:
                                </span>
                                {RELAY_GIFT_EXCUSE_CHIPS.map((excuse, idx) => (
                                  <button
                                    key={`excuse-${idx}`}
                                    type="button"
                                    onClick={() => handleReplyInputChange(excuse)}
                                    className="shrink-0 px-2.5 py-1 rounded-full bg-rose-500/15 hover:bg-rose-500/25 border border-rose-400/35 text-[10px] text-rose-100 max-w-[195px] truncate cursor-pointer"
                                    title={excuse}
                                  >
                                    {excuse}
                                  </button>
                                ))}
                                <span className="shrink-0 text-[9px] font-black uppercase tracking-wider text-amber-300/90 pl-2 pr-1">
                                  🎁 Nudges:
                                </span>
                                {RELAY_GIFT_NUDGE_CHIPS.map((nudge, idx) => (
                                  <button
                                    key={`nudge-${idx}`}
                                    type="button"
                                    onClick={() => handleReplyInputChange(nudge)}
                                    className="shrink-0 px-2.5 py-1 rounded-full bg-amber-500/15 hover:bg-amber-500/25 border border-amber-400/35 text-[10px] text-amber-100 max-w-[195px] truncate cursor-pointer"
                                    title={nudge}
                                  >
                                    {nudge}
                                  </button>
                                ))}
                                <button
                                  type="button"
                                  disabled={draftingAi}
                                  onClick={() => void handleDraftWithAi('gift_nudge')}
                                  className="shrink-0 px-2.5 py-1 rounded-full bg-fuchsia-500/20 hover:bg-fuchsia-500/30 border border-fuchsia-400/40 text-[10px] font-bold text-fuchsia-200 cursor-pointer"
                                  title="AI draft a subtle virtual gift hint"
                                >
                                  ✨ AI Nudge
                                </button>
                              </div>
                            </div>
                          );
                        })()}

                        <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5 max-w-full">
                          {quickReplies.map((qr, i) => (
                            <button
                              key={i}
                              type="button"
                              onClick={() => handleReplyInputChange(qr)}
                              className="shrink-0 px-2.5 py-1 rounded-full bg-white/5 hover:bg-white/10 border border-white/10 text-[10px] text-gray-200 max-w-[180px] truncate cursor-pointer"
                              title={qr}
                            >
                              {qr}
                            </button>
                          ))}
                          <button
                            type="button"
                            onClick={() => setEditingQuick((v) => !v)}
                            className="shrink-0 p-1 rounded-full bg-white/5 hover:bg-white/10 text-gray-400 cursor-pointer"
                            title="Edit quick replies"
                          >
                            <Edit3 className="w-3 h-3" />
                          </button>
                        </div>

                        {editingQuick && (
                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 p-2 rounded-lg bg-black/40 border border-white/10">
                            {quickReplies.map((qr, i) => (
                              <input
                                key={i}
                                value={qr}
                                onChange={(e) => saveQuickReply(i, e.target.value)}
                                className="bg-[#151520] border border-white/10 rounded px-2 py-1 text-[10px] text-white"
                              />
                            ))}
                          </div>
                        )}

                        <form
                          onSubmit={handleSendReply}
                          className="flex items-center gap-2 w-full min-w-0"
                        >
                          <button
                            type="button"
                            onClick={() => void handleDraftWithAi('normal')}
                            disabled={draftingAi}
                            className="shrink-0 p-2.5 sm:px-3 rounded-xl bg-purple-500/20 hover:bg-purple-500/30 border border-purple-400/40 text-purple-200 text-xs font-bold inline-flex items-center justify-center gap-1 disabled:opacity-50 cursor-pointer"
                            title="Draft a suggested human reply (never auto-sends)"
                          >
                            <Sparkles className="w-4 h-4 shrink-0" />
                            <span className="hidden sm:inline">
                              {draftingAi ? 'Drafting...' : 'Draft'}
                            </span>
                          </button>
                          <textarea
                            rows={1}
                            value={replyText}
                            onChange={(e) => handleReplyInputChange(e.target.value)}
                            onBlur={() => {
                              if (activeThread) sendRelayTyping(activeThread, false);
                            }}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter' && !e.shiftKey) {
                                e.preventDefault();
                                void handleSendReply();
                              }
                            }}
                            placeholder={`Reply as ${activeThread.relay?.full_name || `@${activeThread.relay?.username}`}...`}
                            className="flex-1 min-w-0 w-0 max-h-24 bg-[#181C2B] border border-white/15 rounded-xl px-3 py-2.5 text-sm sm:text-xs text-white placeholder:text-gray-400 outline-none focus:border-amber-400 resize-none leading-snug"
                          />
                          <button
                            type="submit"
                            onClick={(e) => {
                              e.preventDefault();
                              void handleSendReply();
                            }}
                            disabled={sendingReply || !replyText.trim()}
                            aria-label="Send reply"
                            className="shrink-0 inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 hover:brightness-105 text-black font-bold text-sm shadow-lg active:scale-95 disabled:opacity-40 cursor-pointer whitespace-nowrap"
                          >
                            {sendingReply ? (
                              <Loader2 className="w-4 h-4 animate-spin shrink-0" />
                            ) : (
                              <Send className="w-4 h-4 shrink-0" />
                            )}
                            <span>{sendingReply ? 'Sending' : 'Send'}</span>
                          </button>
                        </form>
                      </div>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* TAB 2: PENDING REQUESTS */}
            {tab === 'requests' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="text-xs font-bold text-gray-300">
                    {pendingRequests.length} pending connect request(s) across 100 relay accounts
                  </div>
                  {pendingRequests.length > 0 && (
                    <button
                      type="button"
                      disabled={busyReqId === 'ALL'}
                      onClick={() => void handleRequestAction('accept_all')}
                      className="px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <CheckCheck className="w-3.5 h-3.5" />
                      {busyReqId === 'ALL' ? 'Accepting...' : 'Accept All'}
                    </button>
                  )}
                </div>

                {pendingRequests.length === 0 ? (
                  <div className="p-10 text-center text-xs text-gray-500 bg-white/5 rounded-2xl border border-white/10">
                    No pending requests for relay accounts right now.
                  </div>
                ) : (
                  pendingRequests.map((r) => (
                    <div
                      key={r.id}
                      className="p-3.5 rounded-xl bg-[#12121A] border border-white/10 flex flex-wrap items-center justify-between gap-3"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        {r.sender?.avatar_url ? (
                          <img
                            src={r.sender.avatar_url}
                            alt=""
                            className="w-11 h-11 rounded-full object-cover border border-white/15 shrink-0"
                          />
                        ) : (
                          <div className="w-11 h-11 rounded-full bg-white/10 flex items-center justify-center text-xs font-black shrink-0">
                            {(r.sender?.username || 'U').slice(0, 2).toUpperCase()}
                          </div>
                        )}
                        <div className="min-w-0">
                          <div className="text-xs font-bold flex items-center flex-wrap gap-1.5">
                            <span className="truncate">
                              {r.sender?.full_name || r.sender?.username || 'Member'}
                            </span>
                            {r.sender?.username && (
                              <span className="text-[10px] text-gray-400 font-normal">
                                @{r.sender.username}
                              </span>
                            )}
                            {r.sender?.age ? (
                              <span className="px-1.5 py-0.5 rounded bg-white/10 text-[9px] text-gray-200 font-bold">
                                {r.sender.age} yrs
                              </span>
                            ) : null}
                            <span>
                              {r.sender?.country_flag || ''} {r.sender?.country_name || r.sender?.country_code || ''}
                            </span>
                            {r.is_spark && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-400 text-black text-[9px] font-black">
                                ★ SPARK
                              </span>
                            )}
                          </div>
                          <div className="mt-1.5 flex items-center flex-wrap gap-2 text-[10px] text-gray-400">
                            <span>requested →</span>
                            <span
                              className={`inline-flex items-center gap-1.5 pl-1 pr-2 py-0.5 rounded-full border font-bold ${pillClassFor(
                                r.receiver_id
                              )}`}
                            >
                              {r.relay?.avatar_url ? (
                                <img
                                  src={r.relay.avatar_url}
                                  alt=""
                                  className="w-4 h-4 rounded-full object-cover"
                                />
                              ) : null}
                              <span>
                                {r.relay?.full_name || `@${r.relay?.username}`} · {r.relay?.country_flag || ''}{' '}
                                {r.relay?.country_name || r.relay?.country_code || 'GL'}
                              </span>
                            </span>
                            <span>{formatShortTime(r.created_at)}</span>
                          </div>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyReqId === r.id}
                          onClick={() => void handleRequestAction('accept', r)}
                          className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black flex items-center gap-1 disabled:opacity-50"
                        >
                          <Check className="w-3.5 h-3.5" /> Accept
                        </button>
                        <button
                          type="button"
                          disabled={busyReqId === r.id}
                          onClick={() => void handleRequestAction('decline', r)}
                          className="px-3.5 py-1.5 rounded-lg bg-white/10 hover:bg-rose-500/30 text-gray-200 text-xs font-bold disabled:opacity-50"
                        >
                          ✕ Decline
                        </button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            )}

            {/* TAB 3: AI ROSTER STATUS */}
            {tab === 'roster' && (
              <div className="flex-1 overflow-y-auto p-4 space-y-4">
                {/* Live Admin AI Credit & Neuron Command Widget */}
                {roster && (
                  <div className="rounded-2xl border border-amber-400/35 bg-gradient-to-br from-[#16120A] via-[#0E0E16] to-[#090910] p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="text-xs font-black uppercase tracking-wider text-amber-300">
                        ⚡ Live AI Credit &amp; Neuron Command Widget
                      </div>
                      {roster.helpBotTelemetry && (
                        <span className="px-2.5 py-1 rounded-full bg-amber-400/15 border border-amber-400/40 text-[10px] font-black text-amber-200">
                          🤖 Help Bot Revenue: {roster.helpBotTelemetry.totalCoinsEarned} Coins ({roster.helpBotTelemetry.totalQuestions} Qs)
                        </span>
                      )}
                    </div>
                    <div className="flex flex-wrap gap-2 text-[11px] font-bold">
                      <span className={`px-2.5 py-1 rounded-full border ${roster.serviceRoleConfigured !== false ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/20 border-rose-500/50 text-rose-300'}`}>
                        Service Role: {roster.serviceRoleConfigured !== false ? 'OK' : 'MISSING'}
                      </span>
                      <span className={`px-2.5 py-1 rounded-full border ${roster.cloudflareAiConfigured ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/20 border-rose-500/50 text-rose-300'}`}>
                        Cloudflare Workers AI: {roster.cloudflareAiConfigured ? 'OK' : 'MISSING KEYS'} • Neurons Today: ~{(roster.dailyNeurons?.estimatedNeurons || 0).toLocaleString()} / {(roster.dailyNeurons?.dailyFreeLimit || 10000).toLocaleString()}
                      </span>
                      <span className={`px-2.5 py-1 rounded-full border ${roster.magicHourStatus?.ok ? 'bg-sky-500/15 border-sky-400/40 text-sky-200' : 'bg-amber-500/15 border-amber-400/40 text-amber-200'}`}>
                        Magic Hour: {roster.magicHourStatus?.detail || (roster.magicHourConfigured ? 'Configured' : 'Optional')}
                      </span>
                      <span className={`px-2.5 py-1 rounded-full border ${roster.groqConfigured ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-amber-500/20 border-amber-500/50 text-amber-300'}`}>
                        Groq AI: {roster.groqConfigured ? 'OK (Auto-Failover Ready)' : 'Auto-Failover Active'}
                      </span>
                      <span className={`px-2.5 py-1 rounded-full border ${roster.schemaReady !== false ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-300' : 'bg-rose-500/20 border-rose-500/50 text-rose-300'}`}>
                        DB Schema: {roster.schemaReady !== false ? 'READY' : 'MIGRATION NEEDED'}
                      </span>
                    </div>
                  </div>
                )}

                {/* 1-Tap Speed Mode Switch (Natural Human vs Fast Test QA Mode) */}
                {roster && (
                  <div className="p-3.5 rounded-xl bg-gradient-to-r from-purple-950/40 via-[#12121A] to-amber-950/30 border border-purple-500/35 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-black text-white">
                        Autonomous AI Timing Mode
                      </div>
                      <p className="text-[11px] text-gray-400 mt-0.5">
                        {roster.speedMode === 'fast_test'
                          ? '⚡ Fast Test Mode active: AI accepts in 15–45s and replies in 8–20s for instant QA.'
                          : '🌿 Natural Human Mode active: Online accepts in 3–12m, Offline in 10–30m.'}
                      </p>
                    </div>
                    <div className="flex items-center gap-1.5 bg-black/50 p-1 rounded-xl border border-white/10">
                      <button
                        type="button"
                        disabled={togglingSpeed}
                        onClick={() => void handleToggleSpeedMode('natural')}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition ${
                          roster.speedMode !== 'fast_test'
                            ? 'bg-emerald-500 text-black'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        🌿 Natural Human
                      </button>
                      <button
                        type="button"
                        disabled={togglingSpeed}
                        onClick={() => void handleToggleSpeedMode('fast_test')}
                        className={`px-3 py-1.5 rounded-lg text-[11px] font-black transition ${
                          roster.speedMode === 'fast_test'
                            ? 'bg-amber-400 text-black'
                            : 'text-gray-400 hover:text-white'
                        }`}
                      >
                        ⚡ Fast Test (15–45s)
                      </button>
                    </div>
                  </div>
                )}

                {roster?.schemaReady === false && (
                  <div className="p-3 rounded-xl bg-rose-950/40 border border-rose-500/40 text-xs text-rose-200">
                    <strong>Missing SQL Migration:</strong> {roster.schemaError || 'Run latest SQL migration in Supabase SQL Editor.'}
                  </div>
                )}

                {photoQuotaNotice && (
                  <div className="p-3.5 rounded-xl bg-amber-500/15 border border-amber-400/45 text-xs text-amber-100 font-semibold">
                    🌙 {photoQuotaNotice}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="p-4 rounded-xl bg-[#12121A] border border-purple-500/30">
                    <div className="text-[10px] uppercase font-bold text-purple-300">Autonomous AI Personas</div>
                    <div className="text-2xl font-black mt-1">
                      {roster ? `${roster.aiTotal} / 450` : '—'}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      {roster ? `Ready: ${roster.aiReady} / 450 (${roster.aiPendingPhotos} need portraits)` : 'Loading...'}
                    </div>
                    {roster && (
                      <div className="h-1.5 w-full rounded-full bg-white/10 mt-2 overflow-hidden">
                        <div
                          className="h-full bg-purple-500 transition-all"
                          style={{ width: `${Math.min(100, Math.round((roster.aiReady / 450) * 100))}%` }}
                        />
                      </div>
                    )}
                  </div>
                  <div className="p-4 rounded-xl bg-[#12121A] border border-amber-500/30">
                    <div className="text-[10px] uppercase font-bold text-amber-300">Relay Accounts</div>
                    <div className="text-2xl font-black mt-1">
                      {roster ? `${roster.relayTotal} / 100` : '—'}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      {roster ? `Ready: ${roster.relayReady ?? roster.relayTotal} / 100 · colour avatars` : 'Colour monogram avatars'}
                    </div>
                    {roster && (
                      <div className="h-1.5 w-full rounded-full bg-white/10 mt-2 overflow-hidden">
                        <div
                          className="h-full bg-amber-400 transition-all"
                          style={{ width: `${Math.min(100, Math.round((roster.relayTotal / 100) * 100))}%` }}
                        />
                      </div>
                    )}
                  </div>
                  <div className="p-4 rounded-xl bg-[#12121A] border border-white/10">
                    <div className="text-[10px] uppercase font-bold text-gray-400">Real Users &amp; Queue</div>
                    <div className="text-2xl font-black mt-1">
                      {roster ? roster.realTotal ?? '—' : '—'}
                    </div>
                    <div className="text-[11px] text-gray-400 mt-1">
                      {roster ? `Queue: ${roster.queuePending} pending · ${roster.queueFailed} failed` : 'Loading...'}
                    </div>
                  </div>
                </div>

                {rosterProgress && (
                  <div className="p-3.5 rounded-xl bg-black/50 border border-amber-400/35 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                      <span className="text-white">{rosterProgress.label}</span>
                      <span className="text-amber-300 font-mono">
                        Generated: {rosterProgress.current} / {rosterProgress.total}
                        {typeof rosterProgress.neuronsUsed === 'number'
                          ? ` • Free Daily Neurons Used: ~${rosterProgress.neuronsUsed.toLocaleString()} / ${(rosterProgress.neuronsLimit || 10000).toLocaleString()}`
                          : ''}
                      </span>
                    </div>
                    <div className="h-2.5 w-full rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-amber-400 via-emerald-400 to-purple-500 transition-all duration-300"
                        style={{
                          width: `${Math.min(100, Math.round((rosterProgress.current / Math.max(1, rosterProgress.total)) * 100))}%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] text-gray-300">
                      <span>
                        {rosterProgress.created} completed · {rosterProgress.updated} updated
                        {rosterProgress.errors > 0 ? ` · ${rosterProgress.errors} paused/errors` : ''}
                      </span>
                      {rosterBusy && (
                        <button
                          type="button"
                          onClick={() => {
                            stopLoopRef.current = true;
                          }}
                          className="text-rose-300 hover:text-rose-200 font-bold cursor-pointer"
                        >
                          ⏸ Stop After Current Batch
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {roster?.pulseState && (
                  <div className="p-3 rounded-xl bg-white/5 border border-white/10 text-[11px] text-gray-300 flex flex-wrap gap-x-6 gap-y-1">
                    <span>Last Pulse: <strong>{formatShortTime(roster.pulseState.last_pulse_at) || '—'}</strong></span>
                    <span>Last Request Sweep: <strong>{formatShortTime(roster.pulseState.last_request_sweep_at) || '—'}</strong></span>
                    <span>Last Presence Rotate: <strong>{formatShortTime(roster.pulseState.last_presence_at) || '—'}</strong></span>
                    <span>Last Status Wave: <strong>{formatShortTime(roster.pulseState.last_status_wave_at) || '—'}</strong></span>
                  </div>
                )}

                {/* Portrait Provider Mode + 1-Tap Free Generation Controls */}
                <div className="rounded-2xl border border-emerald-400/30 bg-emerald-950/15 p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="text-xs font-black text-emerald-200">
                        🎨 AI Persona Portrait Engine (Safe 4-Image Micro-Batches • Zero 504 Timeouts)
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-[10px] font-black uppercase tracking-wider text-sky-200">
                        Roster Filter: 450 White (US/EU) Only
                      </span>
                    </div>
                    <select
                      value={photoProvider}
                      onChange={(e) => setPhotoProvider(e.target.value as 'auto' | 'cloudflare' | 'magic_hour')}
                      disabled={Boolean(rosterBusy)}
                      className="rounded-lg bg-black/70 border border-white/15 px-2.5 py-1.5 text-[11px] font-bold text-white outline-none focus:border-amber-400"
                    >
                      <option value="auto">Auto (Cloudflare Free First → Magic Hour)</option>
                      <option value="cloudflare">Cloudflare FLUX.1 (Free $0)</option>
                      <option value="magic_hour">Magic Hour</option>
                    </select>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={Boolean(rosterBusy)}
                      onClick={() => void handleRosterAction('photos_cf_free')}
                      className="px-4 py-2.5 rounded-xl bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 hover:brightness-105 text-black text-xs font-black flex items-center gap-1.5 shadow-[0_0_20px_rgba(52,211,153,0.35)] disabled:opacity-50 cursor-pointer"
                    >
                      <Zap className="w-4 h-4" />
                      {rosterBusy === 'photos_cf_free'
                        ? 'Generating Free Portraits (Auto-Batching)...'
                        : '⚡ Generate Remaining Portraits Free (Cloudflare AI)'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(rosterBusy)}
                      onClick={() => void handleRosterAction('photos')}
                      className="px-3.5 py-2.5 rounded-xl bg-indigo-500/80 hover:bg-indigo-500 text-white text-xs font-black flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      <ImagePlus className="w-4 h-4" />
                      {rosterBusy === 'photos' ? 'Running Selected Mode...' : 'Run Selected Provider Mode'}
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(rosterBusy)}
                      onClick={() => void handleRosterAction('sync_bucket')}
                      className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-amber-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                    >
                      {rosterBusy === 'sync_bucket' ? 'Syncing...' : '📥 Sync Uploaded Bucket Photos'}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={Boolean(rosterBusy)}
                    onClick={() => void handleRosterAction('seed_relay_all')}
                    className="px-4 py-2.5 rounded-xl bg-amber-400 hover:bg-amber-300 text-black text-xs font-black disabled:opacity-50 cursor-pointer"
                  >
                    {rosterBusy === 'seed_relay_all' ? 'Seeding Relay...' : '🚀 Seed All 100 Relay Accounts'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(rosterBusy)}
                    onClick={() => void handleRosterAction('seed_ai_all')}
                    className="px-4 py-2.5 rounded-xl bg-purple-500 hover:bg-purple-400 text-white text-xs font-black disabled:opacity-50 cursor-pointer"
                  >
                    {rosterBusy === 'seed_ai_all' ? 'Seeding 450...' : '🚀 Seed All 450 AI Personas'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(rosterBusy)}
                    onClick={() => void handleRosterAction('pulse')}
                    className="px-3.5 py-2.5 rounded-xl bg-white/10 hover:bg-white/20 text-amber-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Zap className="w-4 h-4" />
                    {rosterBusy === 'pulse' ? 'Running...' : 'Run Pulse Test'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(rosterBusy)}
                    onClick={() => void handleRosterAction('export_csv')}
                    className="px-3.5 py-2.5 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/30 border border-emerald-400/40 text-emerald-200 text-xs font-bold flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                  >
                    <Download className="w-4 h-4" />
                    Export Active Users CSV
                  </button>
                </div>

                {rosterLog && (
                  <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[10px] text-gray-300 overflow-x-auto max-h-60">
                    {rosterLog}
                  </pre>
                )}
              </div>
            )}
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
