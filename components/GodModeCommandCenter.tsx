'use client'

import React, { useState, useEffect, useCallback, useRef } from 'react'
import { createClient } from '@/utils/supabase/client'
import { authFetch } from '@/utils/authFetch'
import { countryLabel } from '@/lib/countryDisplay'
import { tierForDob, tierLabel } from '@/lib/ageTier'
import { getCanonicalProductPricing } from '@/lib/pricing/pillar2Pricing'
import {
  CONCRETE_PILLARS,
  PILLAR_DISPLAY_LABELS,
  hasAnySuspension,
  formatSuspendedPillarsBadge,
  normalizeSuspendedPillars,
  type ConcretePillarKey,
  type SuspensionPillarKey,
} from '@/lib/suspension'
import {
  ShieldAlert,
  Users,
  Activity,
  DollarSign,
  Radio,
  Lock,
  Unlock,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Search,
  RefreshCw,
  Eye,
  Trash2,
  Edit3,
  Send,
  Zap,
  Award,
  MessageSquare,
  ShoppingBag,
  Sparkles,
  Ban,
  Plus,
  Clock,
  Terminal,
  ChevronRight,
  ChevronDown,
  Globe,
  Menu,
  X,
  KeyRound,
  Video,
  Download,
  Copy,
  Gift,
  Trophy,
  HelpCircle,
  Cpu,
  BadgeCheck,
  VolumeX,
  LogOut,
  Link2,
  Pin,
  EyeOff
} from 'lucide-react'
import toast from 'react-hot-toast'
import { Room, RoomEvent, Track } from 'livekit-client'
import { Pillar4ServicesAdmin } from './admin/Pillar4ServicesAdmin'
import { CreatorBountyAdmin } from './admin/CreatorBountyAdmin'
import { SystemHealthMonitor } from './admin/SystemHealthMonitor'
import { ExecutiveRevenueStrip } from './admin/ExecutiveRevenueStrip'
import { TreasuryFraudShieldPanel } from './admin/TreasuryFraudShieldPanel'
import { UserHistoryDrawer } from './admin/UserHistoryDrawer'
import { GrantCourseModal } from './admin/GrantCourseModal'
import { PromoStudioPanel } from './admin/PromoStudioPanel'
import { RecoveryRadarPanel } from './admin/RecoveryRadarPanel'
import { EmailBroadcastStudio } from './admin/EmailBroadcastStudio'
import { FALLBACK_RATES_FROM_GHS } from '@/lib/currency/globalFx'
import { Briefcase, Clapperboard } from 'lucide-react'

type ModuleType =
  | 'overwatch'
  | 'user_vault'
  | 'treasury'
  | 'live_radar'
  | 'groups'
  | 'whitelist'
  | 'contests_p2'
  | 'gifts_ledger'
  | 'licenses'
  | 'pillar4_services'
  | 'creator_bounty'
  | 'fraud_shield'
  | 'promo_studio'
  | 'recovery_radar'
  | 'email_broadcast'


export default function GodModeCommandCenter({ adminEmail }: { adminEmail?: string }) {
  const [activeModule, setActiveModule] = useState<ModuleType>('overwatch')
  const [isSyncing, setIsSyncing] = useState(false)
  const [globalStats, setGlobalStats] = useState<any>(null)
  const [platformSettings, setPlatformSettings] = useState<any>(null)
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false)
  const [p4BadgeCount, setP4BadgeCount] = useState(0)
  const [bountyBadgeCount, setBountyBadgeCount] = useState(0)
  const supabase = createClient()

  const apiFetch = useCallback(async (action: string, payload: any = {}) => {
    const res = await authFetch('/api/admin/action', {
      method: 'POST',
      body: JSON.stringify({ action, payload })
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || 'Admin API action failed')
    return data
  }, [])

  const statsInFlightRef = useRef(false)
  const statsDebounceTimerRef = useRef<number | null>(null)

  const fetchOverwatchStats = useCallback(async () => {
    if (statsInFlightRef.current) return
    statsInFlightRef.current = true
    setIsSyncing(true)
    try {
      const data = await apiFetch('FETCH_ALL_STATS')
      setGlobalStats(data)
      if (data?.platformSettings || data?.settings) {
        setPlatformSettings(data.platformSettings || data.settings)
      }
    } catch (err: any) {
      console.error('Stats sync error:', err)
    } finally {
      statsInFlightRef.current = false
      setIsSyncing(false)
    }
  }, [apiFetch])

  const scheduleStatsRefresh = useCallback(() => {
    if (statsDebounceTimerRef.current) return
    statsDebounceTimerRef.current = window.setTimeout(() => {
      statsDebounceTimerRef.current = null
      void fetchOverwatchStats()
    }, 2500)
  }, [fetchOverwatchStats])

  useEffect(() => {
    void fetchOverwatchStats()

    let channel: any = null
    try {
      const channelName = 'admin_overwatch_realtime_' + Math.random().toString(36).substring(2, 9)
      channel = supabase
        .channel(channelName)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, () =>
          scheduleStatsRefresh()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'pillar2_payout_requests' },
          () => scheduleStatsRefresh()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'platform_settings' },
          (payload: any) => {
            if (payload?.new) setPlatformSettings(payload.new)
          }
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'active_live_streams' },
          () => scheduleStatsRefresh()
        )
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'admin_audit_logs' },
          () => scheduleStatsRefresh()
        )
        .subscribe()
    } catch (err) {
      console.warn('Realtime fallback to polling:', err)
    }

    return () => {
      if (statsDebounceTimerRef.current) {
        window.clearTimeout(statsDebounceTimerRef.current)
        statsDebounceTimerRef.current = null
      }
      if (channel) supabase.removeChannel(channel)
    }
  }, [fetchOverwatchStats, scheduleStatsRefresh, supabase])

  // PHASE 3: Reports tab completely removed from navigation bar
  const navItems: {
    id: ModuleType
    label: string
    shortLabel: string
    icon: any
    badge?: number
  }[] = [
    { id: 'overwatch', label: '1. Overwatch & Matrix', shortLabel: 'Overwatch', icon: Activity },
    {
      id: 'user_vault',
      label: '2. User Vault (Supreme)',
      shortLabel: 'Users',
      icon: Users,
      badge: globalStats?.totalUsers
    },
    {
      id: 'treasury',
      label: '3. Payouts & Treasury',
      shortLabel: 'Payouts',
      icon: DollarSign,
      badge: globalStats?.pendingPayoutsCount
    },
    {
      id: 'live_radar',
      label: '4. Live Radar',
      shortLabel: 'Live Radar',
      icon: Radio,
      badge: globalStats?.activeLiveRoomsCount
    },
    { id: 'groups', label: '5. Groups Command', shortLabel: 'Groups', icon: MessageSquare },
    { id: 'whitelist', label: '6. Marketplace Whitelist', shortLabel: 'Whitelist', icon: ShoppingBag },
    { id: 'contests_p2', label: '7. Contests & P2 Hub', shortLabel: 'Contests', icon: Trophy },
    { id: 'gifts_ledger', label: '8. Gifts & Coin Ledger', shortLabel: 'Gifts', icon: Gift },
    { id: 'licenses', label: '9. 3-Pillar Licenses & AI', shortLabel: 'Licenses', icon: Award },
    {
      id: 'pillar4_services',
      label: '🛠️ Pillar 4 · Services',
      shortLabel: 'P4 Services',
      icon: Briefcase,
      badge: p4BadgeCount
    },
    {
      id: 'creator_bounty',
      label: '🎬 Creator Bounty (20K)',
      shortLabel: 'Bounty 20K',
      icon: Clapperboard,
      badge: bountyBadgeCount
    },
    {
      id: 'fraud_shield',
      label: '🚨 Fraud Shield',
      shortLabel: 'Fraud Shield',
      icon: ShieldAlert
    },
    {
      id: 'promo_studio',
      label: '🎟️ Promo Studio',
      shortLabel: 'Promos',
      icon: Sparkles
    },
    {
      id: 'recovery_radar',
      label: '💸 Recovery Radar',
      shortLabel: 'Recovery',
      icon: RefreshCw
    },
    {
      id: 'email_broadcast',
      label: '📧 Email Broadcast',
      shortLabel: 'Broadcast',
      icon: Send
    }
  ]

  const selectModule = (id: ModuleType) => {
    setActiveModule(id)
    setMobileDrawerOpen(false)
  }

  return (
    <div className="min-h-screen w-full max-w-[100vw] overflow-x-hidden bg-[#050507] text-white flex flex-col lg:flex-row font-sans selection:bg-amber-500 selection:text-black">
      {/* MOBILE STICKY TOP HEADER + HORIZONTAL SCROLLABLE TAB PILLS */}
      <div className="lg:hidden sticky top-0 z-40 bg-[#0A0A0E]/95 backdrop-blur-xl border-b border-white/10 w-full">
        <div className="flex items-center justify-between px-3.5 py-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <button
              onClick={() => setMobileDrawerOpen(true)}
              className="w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-amber-400 active:scale-95 transition shrink-0"
              aria-label="Open Navigation Drawer"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="w-8 h-8 rounded-lg bg-gradient-to-br from-amber-500 to-red-600 flex items-center justify-center shadow-md shadow-amber-500/20 shrink-0">
              <Terminal className="w-4 h-4 text-black" />
            </div>
            <div className="min-w-0">
              <h1 className="font-black text-xs tracking-wider uppercase text-white truncate">
                OVERWATCH OS
              </h1>
              <div className="flex items-center gap-1.5">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-widest truncate">
                  35+ ENTERPRISE CONTROLS
                </span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <SystemHealthMonitor compact />
            <button
              onClick={fetchOverwatchStats}
              className="h-10 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-1.5 transition"
              title="Force Sync"
            >
              <RefreshCw className={`w-3.5 h-3.5 text-amber-400 ${isSyncing ? 'animate-spin' : ''}`} />
              <span className="hidden sm:inline">Sync</span>
            </button>
            <a
              href="/"
              className="h-10 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-1 text-gray-300"
            >
              Exit
            </a>
          </div>
        </div>

        {/* Horizontal Touch Tab Bar */}
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar px-3 pb-2.5 pt-0.5">
          {navItems.map((item) => {
            const Icon = item.icon
            const isActive = activeModule === item.id
            return (
              <button
                key={item.id}
                onClick={() => selectModule(item.id)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold whitespace-nowrap transition-all shrink-0 min-h-[38px] ${
                  isActive
                    ? 'bg-gradient-to-r from-amber-500/25 to-red-500/20 border border-amber-500/50 text-amber-300 shadow-sm'
                    : 'bg-white/[0.03] border border-white/5 text-gray-400 hover:text-white'
                }`}
              >
                <Icon className={`w-3.5 h-3.5 ${isActive ? 'text-amber-400' : 'text-gray-500'}`} />
                <span>{item.shortLabel}</span>
                {item.badge !== undefined && item.badge > 0 && (
                  <span
                    className={`px-1.5 py-0.2 rounded-full text-[10px] font-black ${
                      isActive ? 'bg-amber-500 text-black' : 'bg-white/10 text-gray-300'
                    }`}
                  >
                    {item.badge}
                  </span>
                )}
              </button>
            )
          })}
        </div>
      </div>

      {/* MOBILE SLIDE-OVER DRAWER */}
      {mobileDrawerOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/80 backdrop-blur-sm"
            onClick={() => setMobileDrawerOpen(false)}
          />
          <aside className="relative z-10 w-72 max-w-[82vw] bg-[#0A0A0E] border-r border-white/10 flex flex-col justify-between h-full p-4 overflow-y-auto">
            <div>
              <div className="flex items-center justify-between pb-4 mb-4 border-b border-white/10">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-amber-500 to-red-600 flex items-center justify-center">
                    <Terminal className="w-5 h-5 text-black" />
                  </div>
                  <div>
                    <h2 className="font-black text-sm tracking-wider uppercase text-white">
                      OVERWATCH OS
                    </h2>
                    <p className="text-[10px] font-mono text-emerald-400">SUPREME COMMAND</p>
                  </div>
                </div>
                <button
                  onClick={() => setMobileDrawerOpen(false)}
                  className="w-9 h-9 rounded-lg bg-white/5 flex items-center justify-center text-gray-400 hover:text-white"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <nav className="space-y-1.5">
                {navItems.map((item) => {
                  const Icon = item.icon
                  const isActive = activeModule === item.id
                  return (
                    <button
                      key={item.id}
                      onClick={() => selectModule(item.id)}
                      className={`w-full flex items-center justify-between px-3.5 py-3 rounded-xl text-xs font-bold transition-all min-h-[44px] ${
                        isActive
                          ? 'bg-gradient-to-r from-amber-500/20 to-red-500/10 border border-amber-500/40 text-amber-300'
                          : 'text-gray-400 hover:bg-white/5 hover:text-white'
                      }`}
                    >
                      <div className="flex items-center gap-3">
                        <Icon className={`w-4 h-4 ${isActive ? 'text-amber-400' : 'text-gray-500'}`} />
                        <span>{item.label}</span>
                      </div>
                      {item.badge !== undefined && item.badge > 0 && (
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                            isActive ? 'bg-amber-500 text-black' : 'bg-white/10 text-gray-300'
                          }`}
                        >
                          {item.badge}
                        </span>
                      )}
                    </button>
                  )
                })}
              </nav>
            </div>

            <div className="pt-4 border-t border-white/10 space-y-2.5">
              <div className="px-3 py-2 rounded-xl bg-white/[0.02] border border-white/5">
                <p className="text-[10px] text-gray-500 uppercase font-bold">
                  Authenticated Commander
                </p>
                <p className="text-xs font-mono text-amber-400 truncate">
                  {adminEmail || 'earnmegaservice@gmail.com'}
                </p>
              </div>
              <a
                href="/"
                className="w-full py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 text-gray-300 text-xs font-bold flex items-center justify-center gap-2 transition min-h-[44px]"
              >
                <Globe className="w-3.5 h-3.5" /> Return to Main Platform
              </a>
            </div>
          </aside>
        </div>
      )}

      {/* DESKTOP SIDEBAR NAVIGATION */}
      <aside className="hidden lg:flex w-72 bg-[#0A0A0E] border-r border-white/10 flex-col justify-between shrink-0 lg:h-screen lg:sticky lg:top-0">
        <div>
          <div className="p-5 border-b border-white/10 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-500 to-red-600 flex items-center justify-center shadow-lg shadow-amber-500/20">
                <Terminal className="w-5 h-5 text-black" />
              </div>
              <div>
                <h1 className="font-black text-sm tracking-wider uppercase text-white">
                  OVERWATCH OS
                </h1>
                <div className="flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-emerald-400 animate-ping" />
                  <span className="text-[10px] font-mono text-emerald-400 uppercase tracking-widest">
                    ENTERPRISE V3
                  </span>
                </div>
              </div>
            </div>
          </div>

          <nav className="p-3 space-y-1 overflow-y-auto max-h-[calc(100vh-235px)]">
            {navItems.map((item) => {
              const Icon = item.icon
              const isActive = activeModule === item.id
              return (
                <button
                  key={item.id}
                  onClick={() => setActiveModule(item.id)}
                  className={`w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-bold transition-all ${
                    isActive
                      ? 'bg-gradient-to-r from-amber-500/20 to-red-500/10 border border-amber-500/40 text-amber-300 shadow-lg'
                      : 'text-gray-400 hover:bg-white/5 hover:text-white'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <Icon className={`w-4 h-4 ${isActive ? 'text-amber-400' : 'text-gray-500'}`} />
                    <span>{item.label}</span>
                  </div>
                  {item.badge !== undefined && item.badge > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                        isActive ? 'bg-amber-500 text-black' : 'bg-white/10 text-gray-300'
                      }`}
                    >
                      {item.badge}
                    </span>
                  )}
                </button>
              )
            })}
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-2.5">
          <SystemHealthMonitor />
          <div className="px-3 py-2 rounded-xl bg-white/[0.02] border border-white/5">
            <p className="text-[10px] text-gray-500 uppercase font-bold">Authenticated Commander</p>
            <p className="text-xs font-mono text-amber-400 truncate">
              {adminEmail || 'earnmegaservice@gmail.com'}
            </p>
          </div>
          <div className="flex gap-2">
            <button
              onClick={fetchOverwatchStats}
              className="flex-1 py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center justify-center gap-1.5 transition"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncing ? 'animate-spin text-amber-400' : ''}`} />
              Sync
            </button>
            <a
              href="/"
              className="py-2.5 px-3 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center justify-center gap-1.5 text-gray-300 transition"
            >
              <Globe className="w-3.5 h-3.5" /> App
            </a>
          </div>
        </div>
      </aside>

      {/* MAIN COMMAND DECK */}
      <main className="flex-1 min-w-0 w-full overflow-y-auto p-3 sm:p-5 lg:p-8 space-y-6">
        <ExecutiveRevenueStrip onOpenFraudShield={() => selectModule('fraud_shield')} />
        {activeModule === 'overwatch' && (
          <OverwatchModule
            stats={globalStats}
            platformSettings={platformSettings}
            onRefresh={fetchOverwatchStats}
            apiFetch={apiFetch}
          />
        )}
        {activeModule === 'user_vault' && (
          <UserVaultModule apiFetch={apiFetch} onGlobalRefresh={fetchOverwatchStats} />
        )}
        {activeModule === 'treasury' && (
          <TreasuryModule apiFetch={apiFetch} onGlobalRefresh={fetchOverwatchStats} />
        )}
        {activeModule === 'fraud_shield' && (
          <TreasuryFraudShieldPanel onActionDone={fetchOverwatchStats} />
        )}
        {activeModule === 'promo_studio' && <PromoStudioPanel />}
        {activeModule === 'recovery_radar' && <RecoveryRadarPanel />}
        {activeModule === 'email_broadcast' && <EmailBroadcastStudio />}
        {activeModule === 'live_radar' && <LiveRadarModule apiFetch={apiFetch} />}
        {activeModule === 'groups' && <GroupCommandModule apiFetch={apiFetch} />}
        {activeModule === 'whitelist' && <WhitelistModule apiFetch={apiFetch} />}
        {activeModule === 'contests_p2' && (
          <ContestsAndP2HubModule
            apiFetch={apiFetch}
            platformSettings={platformSettings}
            onRefreshSettings={fetchOverwatchStats}
          />
        )}
        {activeModule === 'gifts_ledger' && <GiftsLedgerModule apiFetch={apiFetch} />}
        {activeModule === 'licenses' && (
          <LicenseModule
            apiFetch={apiFetch}
            platformSettings={platformSettings}
            onRefreshSettings={fetchOverwatchStats}
          />
        )}
        {activeModule === 'pillar4_services' && (
          <Pillar4ServicesAdmin
            onBadgeUpdate={(apps, orders) => setP4BadgeCount(apps + orders)}
          />
        )}
        {activeModule === 'creator_bounty' && (
          <CreatorBountyAdmin
            onBadgeUpdate={(pending) => setBountyBadgeCount(pending)}
          />
        )}
      </main>
    </div>
  )
}

/* ============================================================================
   SHARED HELPERS: LIVE ONLINE PRESENCE RADAR, PRIVATE 1-ON-1 VIP TOP-SCREEN
   MESSAGE BEAM COMPOSER MODAL & MILESTONE BONUS BOOSTER MODAL
   ============================================================================ */
function formatPresenceStatus(user: any): {
  isOnlineNow: boolean
  pillarLabel: string
  timeAgoLabel: string
  secondsAgo: number
} {
  const rawPillar = String(user?.current_active_pillar || '').trim()
  const pillarLabel =
    rawPillar === 'Pillar 2 Affiliate'
      ? 'Pillar 2 Affiliate Hub'
      : rawPillar === 'Pillar 1 Chat'
      ? 'Pillar 1 Global Chat'
      : rawPillar === 'Pillar 3 AI'
      ? 'Pillar 3 HorPal AI'
      : rawPillar || 'Homepage'

  if (!user?.last_seen_at) {
    return {
      isOnlineNow: false,
      pillarLabel,
      timeAgoLabel: 'No live heartbeat yet',
      secondsAgo: 999999
    }
  }
  const seenMs = new Date(user.last_seen_at).getTime()
  if (isNaN(seenMs)) {
    return {
      isOnlineNow: false,
      pillarLabel,
      timeAgoLabel: 'Offline',
      secondsAgo: 999999
    }
  }
  const secondsAgo = Math.max(0, Math.floor((Date.now() - seenMs) / 1000))
  const isOnlineNow = secondsAgo <= 60
  let timeAgoLabel = `Active ${secondsAgo}s ago`
  if (secondsAgo >= 86400) {
    timeAgoLabel = `Active ${Math.floor(secondsAgo / 86400)}d ago`
  } else if (secondsAgo >= 3600) {
    timeAgoLabel = `Active ${Math.floor(secondsAgo / 3600)}h ago`
  } else if (secondsAgo >= 60) {
    timeAgoLabel = `Active ${Math.floor(secondsAgo / 60)}m ago`
  }
  return {
    isOnlineNow,
    pillarLabel,
    timeAgoLabel,
    secondsAgo
  }
}

const DEFAULT_SUSPENSION_REASON =
  'Your account has been temporarily suspended by Administration. Please contact support to resolve.'

const adminModalCloseStack: Array<() => void> = []
let adminPopstateListenerAttached = false

function ensureAdminPopstateListener() {
  if (adminPopstateListenerAttached || typeof window === 'undefined') return
  adminPopstateListenerAttached = true
  window.addEventListener('popstate', () => {
    if (adminModalCloseStack.length > 0) {
      const topClose = adminModalCloseStack.pop()
      if (topClose) topClose()
    }
  })
}

function useAdminModalBackGuard(isOpen: boolean, onClose: () => void) {
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  useEffect(() => {
    if (!isOpen || typeof window === 'undefined') return
    ensureAdminPopstateListener()
    const handler = () => {
      onCloseRef.current()
    }
    adminModalCloseStack.push(handler)
    try {
      window.history.pushState({ adminModal: true }, '')
    } catch {}

    return () => {
      const idx = adminModalCloseStack.lastIndexOf(handler)
      if (idx !== -1) {
        adminModalCloseStack.splice(idx, 1)
      }
    }
  }, [isOpen])
}

function SuspendUserModal({
  targetUser,
  onClose,
  apiFetch,
  onSuccess
}: {
  targetUser: any
  onClose: () => void
  apiFetch: any
  onSuccess: (updatedUser: any) => void
}) {
  useAdminModalBackGuard(true, onClose)

  const initialNormalized = normalizeSuspendedPillars(targetUser?.suspended_pillars)
  const initialAll =
    Boolean(targetUser?.is_suspended) ||
    Boolean(targetUser?.is_banned) ||
    initialNormalized.includes('all') ||
    CONCRETE_PILLARS.every((p) => initialNormalized.includes(p))

  const [selectedPillars, setSelectedPillars] = useState<ConcretePillarKey[]>(
    initialAll
      ? [...CONCRETE_PILLARS]
      : (initialNormalized.filter((p) => p !== 'all') as ConcretePillarKey[])
  )
  const [reason, setReason] = useState(
    targetUser?.suspension_reason || DEFAULT_SUSPENSION_REASON
  )
  const [submitting, setSubmitting] = useState(false)

  const allSelected = CONCRETE_PILLARS.every((p) => selectedPillars.includes(p))
  const currentlySuspended = hasAnySuspension(targetUser)

  const displayName =
    targetUser?.full_name ||
    targetUser?.username ||
    (targetUser?.email ? targetUser.email.split('@')[0] : 'Citizen')

  const togglePillar = (key: ConcretePillarKey) => {
    setSelectedPillars((prev) =>
      prev.includes(key) ? prev.filter((item) => item !== key) : [...prev, key]
    )
  }

  const toggleAllPillars = () => {
    setSelectedPillars(allSelected ? [] : [...CONCRETE_PILLARS])
  }

  const persistSuspension = async (pillarsToApply: SuspensionPillarKey[], liftAll = false) => {
    const cleanReason = reason.trim() || DEFAULT_SUSPENSION_REASON
    let updatedUser: any = null

    try {
      const supabase = createClient()
      const { data: sess } = await supabase.auth.getSession()
      const token = sess?.session?.access_token
      if (token) {
        const resp = await fetch('/api/admin/users/suspend', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            userId: targetUser.id,
            suspendedPillars: liftAll ? [] : pillarsToApply,
            reason: liftAll ? null : cleanReason,
            liftAll,
          }),
        })
        const parsed = await resp.json().catch(() => ({}))
        if (resp.ok && parsed?.success) {
          updatedUser = parsed.user || parsed.profile
        } else if (resp.status !== 401 && resp.status !== 403) {
          throw new Error(parsed?.error || 'Suspension request failed')
        }
      }
    } catch (err: any) {
      if (err?.message && err.message !== 'Failed to fetch') {
        throw err
      }
    }

    if (!updatedUser) {
      const res = await apiFetch('toggle_suspend_user', {
        userId: targetUser.id,
        isSuspended: !liftAll && (pillarsToApply.includes('all') || CONCRETE_PILLARS.every((p) => pillarsToApply.includes(p))),
        suspendedPillars: liftAll ? [] : pillarsToApply,
        reason: liftAll ? null : cleanReason,
        suspension_reason: liftAll ? null : cleanReason,
      })
      updatedUser = res?.user || res?.profile
    }

    const isAll = !liftAll && (pillarsToApply.includes('all') || CONCRETE_PILLARS.every((p) => pillarsToApply.includes(p)))
    const finalPillars: SuspensionPillarKey[] = liftAll ? [] : isAll ? ['all'] : pillarsToApply
    const anyActive = finalPillars.length > 0

    return (
      updatedUser || {
        ...targetUser,
        is_suspended: isAll,
        is_banned: false,
        suspended_pillars: finalPillars,
        suspension_reason: anyActive ? cleanReason : null,
        suspended_at: anyActive ? new Date().toISOString() : null,
        status: isAll ? 'suspended' : 'active',
      }
    )
  }

  const handleConfirmSuspend = async (e: React.FormEvent) => {
    e.preventDefault()
    if (selectedPillars.length === 0) {
      toast.error('Select at least one pillar to suspend, or click Lift Suspension / Restore Access.')
      return
    }
    setSubmitting(true)
    try {
      const payloadPillars: SuspensionPillarKey[] = allSelected ? ['all'] : selectedPillars
      const updated = await persistSuspension(payloadPillars, false)
      const scopeLabel = allSelected
        ? 'All Pillars'
        : selectedPillars.map((p) => PILLAR_DISPLAY_LABELS[p]).join(', ')
      toast.success(`🚫 Suspended ${displayName} on ${scopeLabel} in real time!`)
      onSuccess(updated)
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'Failed to apply suspension')
    } finally {
      setSubmitting(false)
    }
  }

  const handleLiftSuspension = async () => {
    setSubmitting(true)
    try {
      const updated = await persistSuspension([], true)
      toast.success(`✅ Restored full HorPal access for ${displayName} in real time!`)
      onSuccess(updated)
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'Failed to restore access')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/35 bg-zinc-950 shadow-[0_0_80px_rgba(239,68,68,0.35)]">
        {/* Pinned Sticky Top Navigation Bar */}
        <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5 transition"
          >
            ← Back to Users
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center hover:bg-red-500/35 transition"
          >
            ✕
          </button>
        </div>

        {/* Scrollable Modal Body */}
        <div className="overflow-y-auto flex-1 p-4 space-y-4">
          <div>
            <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 text-[10px] font-black uppercase tracking-widest mb-1.5">
              🚫 Per-Pillar Real-Time Access Control
            </span>
            <h3 className="text-lg font-black text-white">
              Suspend / Manage Pillar Access
            </h3>
            <p className="text-xs font-mono text-gray-300 mt-1">
              Target: <strong className="text-white">{displayName}</strong> ({targetUser?.email || 'No email'})
            </p>
            {currentlySuspended && (
              <div className="mt-2 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-red-600/25 border border-red-500/45 text-red-200 text-[11px] font-black">
                Currently Suspended: {formatSuspendedPillarsBadge(targetUser) || 'ALL PILLARS'}
              </div>
            )}
          </div>

          <form onSubmit={handleConfirmSuspend} className="space-y-4">
            {/* Exact Pillar Checkboxes */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-[11px] font-black uppercase tracking-wider text-amber-300">
                  Select Pillar(s) to Suspend
                </label>
                <button
                  type="button"
                  onClick={toggleAllPillars}
                  className={`px-2.5 py-1 rounded-lg text-[10px] font-black uppercase border transition ${
                    allSelected
                      ? 'bg-red-600 border-red-400 text-white'
                      : 'bg-red-600/15 border-red-500/40 text-red-200 hover:bg-red-600/30'
                  }`}
                >
                  {allSelected ? '✓ All Pillars Selected' : '🚫 Suspend All Pillars'}
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {CONCRETE_PILLARS.map((pillarKey) => {
                  const checked = selectedPillars.includes(pillarKey)
                  return (
                    <label
                      key={pillarKey}
                      className={`flex items-center gap-2.5 p-3 rounded-xl border cursor-pointer transition select-none ${
                        checked
                          ? 'bg-red-950/45 border-red-500/70 text-white shadow-sm shadow-red-600/20'
                          : 'bg-black/60 border-white/10 text-gray-300 hover:border-white/25'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => togglePillar(pillarKey)}
                        className="w-4 h-4 accent-red-500 rounded cursor-pointer"
                      />
                      <span className="text-xs font-bold leading-snug">
                        {PILLAR_DISPLAY_LABELS[pillarKey]}
                      </span>
                    </label>
                  )
                })}
              </div>
              <p className="text-[11px] text-gray-400">
                Non-checked pillars remain fully open. Suspended pillar(s) lock immediately in UI &amp; APIs and display the appeal screen to <span className="text-amber-300 font-mono">horpalservice@gmail.com</span>.
              </p>
            </div>

            <div>
              <label className="text-[11px] font-black uppercase tracking-wider text-gray-300 block mb-1.5">
                Suspension Reason (Shown Live on User&apos;s Lock Screen)
              </label>
              <textarea
                rows={3}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder={DEFAULT_SUSPENSION_REASON}
                className="w-full bg-black border border-red-500/40 focus:border-red-400 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white outline-none"
              />
            </div>

            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setReason('Violation of community guidelines.')}
                className="px-2.5 py-1 rounded-lg bg-red-500/15 hover:bg-red-500/25 border border-red-500/30 text-red-200 text-[10px] font-bold"
              >
                Community Guidelines
              </button>
              <button
                type="button"
                onClick={() =>
                  setReason(
                    'Your access has been temporarily suspended for security verification. Submit an appeal below to verify and restore access.'
                  )
                }
                className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-200 text-[10px] font-bold"
              >
                Security Verification Hold
              </button>
              <button
                type="button"
                onClick={() => setReason(DEFAULT_SUSPENSION_REASON)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-gray-200 text-[10px] font-bold"
              >
                Default Notice
              </button>
            </div>

            <button
              type="submit"
              disabled={submitting || selectedPillars.length === 0}
              className="w-full py-3 px-5 rounded-xl bg-red-600 hover:bg-red-500 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-red-600/30 transition"
            >
              {submitting
                ? 'Applying Suspension...'
                : allSelected
                ? '🚫 Apply Full Suspension (All Pillars)'
                : `🚫 Apply Suspension (${selectedPillars.length} Pillar${selectedPillars.length === 1 ? '' : 's'})`}
            </button>
          </form>

          {currentlySuspended && (
            <button
              type="button"
              disabled={submitting}
              onClick={handleLiftSuspension}
              className="w-full py-3 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-emerald-600/30 transition"
            >
              {submitting ? 'Restoring Access...' : '✅ Lift Suspension / Restore Access'}
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] py-3 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-2 transition"
          >
            ← Close & Return to User Vault
          </button>
        </div>
      </div>
    </div>
  )
}

function PrivateVipBeamModal({
  targetUser,
  onClose,
  apiFetch,
  onSent
}: {
  targetUser: any
  onClose: () => void
  apiFetch: any
  onSent?: () => void
}) {
  useAdminModalBackGuard(true, onClose)
  const [theme, setTheme] = useState<'royal_gold' | 'emerald_vip' | 'crimson_alert' | 'cyber_diamond'>('royal_gold')
  const [title, setTitle] = useState('')
  const [message, setMessage] = useState('')
  const [ctaText, setCtaText] = useState('')
  const [ctaUrl, setCtaUrl] = useState('')
  const [sending, setSending] = useState(false)
  const [history, setHistory] = useState<any[]>([])
  const [loadingHistory, setLoadingHistory] = useState(false)

  const displayName =
    targetUser?.full_name ||
    targetUser?.username ||
    (targetUser?.email ? targetUser.email.split('@')[0] : 'Citizen')

  const loadUserBeamHistory = useCallback(async () => {
    if (!targetUser?.id) return
    setLoadingHistory(true)
    try {
      const res = await apiFetch('FETCH_USER_DIRECT_MESSAGES', {
        targetUserId: targetUser.id,
        limit: 15
      })
      setHistory(res?.messages || [])
    } catch {} finally {
      setLoadingHistory(false)
    }
  }, [apiFetch, targetUser?.id])

  useEffect(() => {
    void loadUserBeamHistory()
    const timer = setInterval(() => {
      void loadUserBeamHistory()
    }, 4000)
    return () => clearInterval(timer)
  }, [loadUserBeamHistory])

  const luxuryThemes: Array<{
    id: 'royal_gold' | 'emerald_vip' | 'crimson_alert' | 'cyber_diamond'
    title: string
    subtitle: string
    badgeLabel: string
    borderClass: string
  }> = [
    {
      id: 'royal_gold',
      title: '👑 Royal Gold VIP',
      subtitle: '24K Gold metallic border, obsidian glass background, floating crown icon',
      badgeLabel: '👑 EXECUTIVE DIRECTIVE',
      borderClass: 'border-amber-400 bg-amber-500/15 text-amber-200'
    },
    {
      id: 'emerald_vip',
      title: '💎 Emerald Treasury',
      subtitle: 'Emerald neon glow, wealth/payout verification badge',
      badgeLabel: '💎 EMERALD TREASURY VERIFIED',
      borderClass: 'border-emerald-400 bg-emerald-500/15 text-emerald-200'
    },
    {
      id: 'crimson_alert',
      title: '🚨 Priority Security Notice',
      subtitle: 'Ruby crimson executive alert border',
      badgeLabel: '🚨 PRIORITY SECURITY NOTICE',
      borderClass: 'border-rose-500 bg-rose-500/15 text-rose-200'
    },
    {
      id: 'cyber_diamond',
      title: '🎉 Prestigious Congratulations',
      subtitle: 'Animated confetti shimmer + diamond trophy badge',
      badgeLabel: '🎉 PRESTIGIOUS CONGRATULATIONS',
      borderClass: 'border-cyan-400 bg-cyan-500/15 text-cyan-200'
    }
  ]

  const handleSendBeam = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!title.trim() || !message.trim()) {
      toast.error('Please enter both a Headline Title and Message Body')
      return
    }
    setSending(true)
    try {
      const selectedThemeObj = luxuryThemes.find((t) => t.id === theme)
      await apiFetch('SEND_DIRECT_USER_MESSAGE', {
        targetUserId: targetUser.id,
        targetEmail: targetUser.email || '',
        theme,
        badgeLabel: selectedThemeObj?.badgeLabel || '👑 EXECUTIVE DIRECTIVE',
        title: title.trim(),
        message: message.trim(),
        ctaText: ctaText.trim() || null,
        ctaUrl: ctaUrl.trim() || null
      })
      toast.success(`👑 Private top-screen message beamed to ${displayName}!`)
      setTitle('')
      setMessage('')
      await loadUserBeamHistory()
      onSent?.()
    } catch (err: any) {
      toast.error(err.message || 'Failed to beam message')
    } finally {
      setSending(false)
    }
  }

  const handleRecallMessage = async (msgId?: string) => {
    try {
      await apiFetch('CLEAR_DIRECT_USER_MESSAGE', {
        messageId: msgId,
        targetUserId: targetUser.id
      })
      toast.success('🗑️ Active top-screen message recalled from user screen!')
      await loadUserBeamHistory()
      onSent?.()
    } catch (err: any) {
      toast.error(err.message || 'Failed to recall message')
    }
  }

  return (
    <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-[0_0_80px_rgba(245,158,11,0.3)]">
        {/* Pinned Sticky Top Navigation Bar Inside the Modal (Always Visible on Screen) */}
        <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5 transition"
          >
            ← Back to Users
          </button>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center hover:bg-red-500/35 transition"
          >
            ✕
          </button>
        </div>

        {/* Internal Scrollable Body */}
        <div className="overflow-y-auto flex-1 p-4 space-y-5">
          <div className="border-b border-white/10 pb-3.5">
            <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/40 text-amber-300 text-[10px] font-black uppercase tracking-widest mb-1.5">
              💬 Private 1-on-1 VIP Top-Screen Beam
            </div>
            <h3 className="text-lg sm:text-xl font-black text-white">
              👑 Send Private Top-Screen Message
            </h3>
            <p className="text-xs font-mono text-amber-300 mt-1">
              To: <strong className="text-white">{displayName}</strong> ({targetUser?.email || 'No email'}) — Only you and this user will see this message
            </p>
          </div>

        <form onSubmit={handleSendBeam} className="space-y-4">
          {/* 1 of 4 Luxury Card Themes */}
          <div>
            <label className="text-[11px] font-black uppercase tracking-wider text-gray-300 block mb-2">
              1. Pick Luxury Card Theme
            </label>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {luxuryThemes.map((t) => {
                const isSelected = theme === t.id
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTheme(t.id)}
                    className={`p-3 rounded-2xl border text-left transition ${
                      isSelected
                        ? `${t.borderClass} border-2 shadow-lg`
                        : 'bg-black/60 border-white/10 text-gray-400 hover:border-white/25'
                    }`}
                  >
                    <div className="font-black text-xs text-white mb-0.5">{t.title}</div>
                    <div className="text-[10px] text-gray-300 leading-snug">{t.subtitle}</div>
                  </button>
                )
              })}
            </div>
          </div>

          {/* Quick Presets */}
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-[10px] font-bold uppercase text-gray-400 mr-1">Quick Fill:</span>
            <button
              type="button"
              onClick={() => {
                setTheme('royal_gold')
                setTitle(`👑 Executive Message for ${displayName}`)
                setMessage(
                  `Hi ${displayName}, this is Gerald (Founder). Your account is under VIP executive priority. Let's scale your daily results this week!`
                )
                setCtaText('Open Pillar 2 Hub')
                setCtaUrl('/affiliate')
              }}
              className="px-2.5 py-1 rounded-lg bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/30 text-amber-300 text-[10px] font-bold"
            >
              👑 Executive VIP Greeting
            </button>
            <button
              type="button"
              onClick={() => {
                setTheme('emerald_vip')
                setTitle('💎 Treasury Payout Verification Update')
                setMessage(
                  `Hi ${displayName}, your affiliate treasury profile has been verified by Admin. Your settlement is being processed with priority.`
                )
                setCtaText('View Payout Status')
                setCtaUrl('/affiliate?section=payouts')
              }}
              className="px-2.5 py-1 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/30 text-emerald-300 text-[10px] font-bold"
            >
              💎 Treasury Verification
            </button>
            <button
              type="button"
              onClick={() => {
                setTheme('cyber_diamond')
                setTitle(`🎉 Prestigious Congratulations, ${displayName}!`)
                setMessage(
                  `Outstanding performance! Gerald (Founder) is recognizing your momentum on HorPal. Keep pushing to the top of the leaderboard!`
                )
                setCtaText('Open Affiliate Dashboard')
                setCtaUrl('/affiliate')
              }}
              className="px-2.5 py-1 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/25 border border-cyan-500/30 text-cyan-300 text-[10px] font-bold"
            >
              🎉 Congratulations Card
            </button>
          </div>

          {/* Headline Title & Message Body */}
          <div className="space-y-3">
            <div>
              <label className="text-[11px] font-black uppercase tracking-wider text-gray-300 block mb-1">
                2. Headline Title
              </label>
              <input
                type="text"
                required
                placeholder="e.g. 👑 Personal Executive Note from Gerald (Founder)"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                className="w-full bg-black border border-white/15 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm font-bold text-white outline-none"
              />
            </div>

            <div>
              <label className="text-[11px] font-black uppercase tracking-wider text-gray-300 block mb-1">
                3. Private Message Body
              </label>
              <textarea
                rows={3}
                required
                placeholder="Type your private 1-on-1 message that will pin to the very top of ONLY this user's phone screen..."
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                className="w-full bg-black border border-white/15 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-xs sm:text-sm text-white outline-none"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="text-[10px] font-bold uppercase text-gray-400 block mb-1">
                  Optional Action Button Text
                </label>
                <input
                  type="text"
                  placeholder="e.g. Open Pillar 2 Hub"
                  value={ctaText}
                  onChange={(e) => setCtaText(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white outline-none"
                />
              </div>
              <div>
                <label className="text-[10px] font-bold uppercase text-gray-400 block mb-1">
                  Optional Action Link URL
                </label>
                <input
                  type="text"
                  placeholder="e.g. /affiliate"
                  value={ctaUrl}
                  onChange={(e) => setCtaUrl(e.target.value)}
                  className="w-full bg-black border border-white/15 rounded-xl px-3 py-2 text-xs font-mono text-white outline-none"
                />
              </div>
            </div>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <button
              type="submit"
              disabled={sending}
              className="flex-1 py-3 px-5 rounded-xl bg-gradient-to-r from-amber-400 via-yellow-400 to-orange-400 hover:brightness-110 text-black font-black text-xs uppercase tracking-wider shadow-lg shadow-amber-500/25"
            >
              {sending ? 'Beaming to User Screen...' : '👑 Beam Private Message to Top of User Screen'}
            </button>
            <button
              type="button"
              onClick={() => handleRecallMessage()}
              className="py-3 px-4 rounded-xl bg-red-500/15 hover:bg-red-500/30 border border-red-500/40 text-red-300 font-black text-xs uppercase tracking-wider"
            >
              🗑️ Clear / Recall Active Message
            </button>
          </div>
        </form>

        {/* Live Delivery & Read Status */}
        <div className="border-t border-white/10 pt-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-black uppercase tracking-wider text-amber-300">
              📡 Live Delivery & Read Status ({history.length})
            </span>
            <button
              type="button"
              onClick={loadUserBeamHistory}
              className="text-[11px] text-gray-400 hover:text-white flex items-center gap-1"
            >
              <RefreshCw className={`w-3 h-3 ${loadingHistory ? 'animate-spin' : ''}`} /> Refresh Status
            </button>
          </div>

          {history.length === 0 ? (
            <div className="p-4 rounded-xl bg-black/50 border border-white/5 text-center text-xs text-gray-500">
              No private top-screen messages sent to this user yet.
            </div>
          ) : (
            <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
              {history.map((m: any) => (
                <div
                  key={m.id}
                  className="p-3 rounded-xl bg-black/60 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-black text-white truncate">{m.title}</span>
                      {m.is_active ? (
                        <span className="px-2 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-[10px] font-black">
                          🟢 Active on User&apos;s Screen
                        </span>
                      ) : m.acknowledged_at ? (
                        <span className="px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-black">
                          ✅ Read & Acknowledged by User at {new Date(m.acknowledged_at).toLocaleTimeString()}
                        </span>
                      ) : (
                        <span className="px-2 py-0.5 rounded-full bg-white/10 text-gray-400 text-[10px] font-bold">
                          Recalled / Cleared
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-gray-400 truncate mt-0.5">{m.message}</p>
                  </div>
                  {m.is_active && (
                    <button
                      type="button"
                      onClick={() => handleRecallMessage(m.id)}
                      className="shrink-0 px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/35 border border-red-500/40 text-red-300 text-[10px] font-black"
                    >
                      🗑️ Clear / Recall Message
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom Close & Return to User Vault Button */}
        <button
          type="button"
          onClick={onClose}
          className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-amber-500/30 text-white text-sm font-black flex items-center justify-center gap-2 transition"
        >
          ← Close &amp; Return to User Vault
        </button>
        </div>
      </div>
    </div>
  )
}

function MilestoneBonusModal({
  targetUser,
  onClose,
  apiFetch,
  onSuccess
}: {
  targetUser: any
  onClose: () => void
  apiFetch: any
  onSuccess: (updatedBalance: number) => void
}) {
  const [amountGhs, setAmountGhs] = useState('50')
  const [reason, setReason] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useAdminModalBackGuard(true, onClose)

  const displayName =
    targetUser?.full_name ||
    targetUser?.username ||
    (targetUser?.email ? targetUser.email.split('@')[0] : 'VIP Affiliate')

  const handleAward = async (e: React.FormEvent) => {
    e.preventDefault()
    const num = Number(amountGhs)
    if (!Number.isFinite(num) || num <= 0) {
      toast.error('Please enter a valid positive GH₵ bonus amount')
      return
    }
    setSubmitting(true)
    try {
      const res = await apiFetch('AWARD_MILESTONE_BONUS', {
        targetUserId: targetUser.id,
        amountGhs: num,
        reason: reason.trim() || undefined
      })
      toast.success(
        `🏆 Awarded +GH₵ ${num.toFixed(2)} Milestone Bonus to ${displayName} & beamed celebratory trophy card!`
      )
      onSuccess(Number(res?.newBalance ?? 0))
      onClose()
    } catch (err: any) {
      toast.error(err.message || 'Failed to award milestone bonus')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
      <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-[0_0_70px_rgba(56,189,248,0.3)]">
        <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
          >
            ← Back to Users
          </button>
          <span className="text-[11px] font-black uppercase tracking-widest text-cyan-300">
            🏆 Milestone Booster
          </span>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
            aria-label="Close modal"
          >
            ✕
          </button>
        </div>

        <div className="overflow-y-auto flex-1 p-4 space-y-4">
          <div>
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-400/40 text-cyan-300 text-[10px] font-black uppercase tracking-widest mb-1">
              🏆 Executive Milestone Booster
            </span>
            <h3 className="text-lg font-black text-white">
              Award Instant Milestone Bonus (+GH₵)
            </h3>
            <p className="text-xs text-gray-400 font-mono mt-0.5">
              Recipient: <strong className="text-white">{displayName}</strong> ({targetUser?.email})
            </p>
          </div>

          <form onSubmit={handleAward} className="space-y-3.5">
            <div>
              <label className="text-[11px] font-black uppercase text-gray-300 block mb-1">
                Bonus Amount to Credit (+GH₵)
              </label>
              <div className="flex gap-2">
                <input
                  type="number"
                  step="0.01"
                  min="1"
                  required
                  value={amountGhs}
                  onChange={(e) => setAmountGhs(e.target.value)}
                  className="flex-1 bg-black border border-white/15 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-base font-mono font-black text-emerald-400 outline-none"
                />
                {['50', '100', '250', '500'].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setAmountGhs(preset)}
                    className="px-2.5 py-2 rounded-xl bg-white/5 hover:bg-white/15 border border-white/10 text-xs font-mono font-bold text-cyan-300"
                  >
                    +{preset}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="text-[11px] font-black uppercase text-gray-300 block mb-1">
                Celebratory Top-Screen Trophy Message (Optional)
              </label>
              <textarea
                rows={3}
                placeholder={`Leave blank for default celebratory message to ${displayName}...`}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                className="w-full bg-black border border-white/15 focus:border-cyan-400 rounded-xl px-3.5 py-2.5 text-xs text-white outline-none"
              />
            </div>

            <div className="flex gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="flex-1 py-2.5 rounded-xl bg-white/10 text-xs font-bold text-gray-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="flex-1 py-2.5 px-4 rounded-xl bg-gradient-to-r from-cyan-400 via-sky-400 to-amber-300 text-black font-black text-xs uppercase tracking-wider"
              >
                {submitting ? 'Crediting & Beaming...' : `🏆 Credit +GH₵ ${amountGhs || 0} & Beam Trophy`}
              </button>
            </div>
          </form>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-1.5"
          >
            ← Close &amp; Return to User Vault
          </button>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   MODULE 1: OVERWATCH & MATRIX (#1, #3, #4, #5, #6, #7, #8, #21, #35 + PHASE 2 VAULT)
   ============================================================================ */
function OverwatchModule({
  stats,
  platformSettings,
  onRefresh,
  apiFetch
}: {
  stats: any
  platformSettings: any
  onRefresh: () => void
  apiFetch: any
}) {
  // Private 1-on-1 VIP Beam Modal state from Overwatch Live Presence Radar
  const [beamTargetUser, setBeamTargetUser] = useState<any | null>(null)
  // #6 Full-Screen Popup Broadcast Modal state
  const [popupTitle, setPopupTitle] = useState('')
  const [popupMessage, setPopupMessage] = useState('')
  const [popupCtaText, setPopupCtaText] = useState('')
  const [popupCtaUrl, setPopupCtaUrl] = useState('')
  const [sendingPopup, setSendingPopup] = useState(false)

  // #5 Global Sticky Announcement Marquee & Maintenance message
  const [maintenanceMessage, setMaintenanceMessage] = useState(
    platformSettings?.maintenance_message ||
      'HorPal is undergoing a scheduled system upgrade. Back shortly!'
  )
  const [announcementBanner, setAnnouncementBanner] = useState(
    platformSettings?.global_announcement_banner || ''
  )
  const [savingBanner, setSavingBanner] = useState(false)

  // #4 Dynamic Paywall Price Editor state
  const [prices, setPrices] = useState({
    p1_entry_price_ghs: 50,
    p2_entry_price_ghs: 90,
    p2_renewal_price_ghs: 45,
    p3_weekly_price_ghs: 50,
    p3_pro_price_ghs: 100,
    p3_premium_price_ghs: 200
  })
  const [savingPrices, setSavingPrices] = useState(false)

  // #3 Manual Paystack Reference Grant Tool state
  const [manualEmail, setManualEmail] = useState('')
  const [manualPillar, setManualPillar] = useState('1')
  const [manualTier, setManualTier] = useState('pro')
  const [manualRef, setManualRef] = useState('')
  const [grantingManual, setGrantingManual] = useState(false)

  // #21 Global Coin Airdrop state
  const [airdropCoins, setAirdropCoins] = useState('50')
  const [airdropSegment, setAirdropSegment] = useState<'ALL_P1' | 'PRO_PREMIUM_ONLY'>('ALL_P1')
  const [airdropMsg, setAirdropMsg] = useState('🎁 Supreme Admin Bonus Coin Airdrop!')
  const [sendingAirdrop, setSendingAirdrop] = useState(false)

  // #7 Subscription Expiry Alert Inbox state
  const [expiryAlerts, setExpiryAlerts] = useState<any[]>([])
  const [loadingAlerts, setLoadingAlerts] = useState(false)

  // #8 CSV Exporter state
  const [exportingCsv, setExportingCsv] = useState(false)

  // Phase 2: Hidden & PIN-shielded Kill Switch Vault state
  const [vaultExpanded, setVaultExpanded] = useState(false)
  const [vaultUnlocked, setVaultUnlocked] = useState(false)
  const [vaultPinInput, setVaultPinInput] = useState('')
  const [pendingKillSwitch, setPendingKillSwitch] = useState<{
    key: string
    name: string
    targetValue: boolean
    description: string
  } | null>(null)
  const [confirmText, setConfirmText] = useState('')
  const [executingSwitch, setExecutingSwitch] = useState(false)

  useAdminModalBackGuard(Boolean(pendingKillSwitch), () => {
    setPendingKillSwitch(null)
    setConfirmText('')
  })

  useEffect(() => {
    const s = platformSettings || stats?.platformSettings || stats?.settings
    if (s) {
      setMaintenanceMessage(
        s.maintenance_message || 'HorPal is undergoing a scheduled system upgrade. Back shortly!'
      )
      setAnnouncementBanner(s.global_announcement_banner || '')
      setPrices({
        p1_entry_price_ghs: Number(s.p1_entry_price_ghs ?? 50),
        p2_entry_price_ghs: Number(s.p2_entry_price_ghs ?? 90),
        p2_renewal_price_ghs: Number(s.p2_renewal_price_ghs ?? 45),
        p3_weekly_price_ghs: Number(s.p3_weekly_price_ghs ?? 50),
        p3_pro_price_ghs: Number(s.p3_pro_price_ghs ?? 100),
        p3_premium_price_ghs: Number(s.p3_premium_price_ghs ?? 200)
      })
    }
  }, [platformSettings, stats])

  const loadExpiryAlerts = useCallback(async () => {
    setLoadingAlerts(true)
    try {
      const res = await apiFetch('SCAN_EXPIRING_SUBSCRIPTIONS')
      setExpiryAlerts(res.alerts || [])
    } catch {} finally {
      setLoadingAlerts(false)
    }
  }, [apiFetch])

  useEffect(() => {
    void loadExpiryAlerts()
  }, [loadExpiryAlerts])

  const handlePushPopup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!popupMessage.trim()) return
    setSendingPopup(true)
    try {
      await apiFetch('PUSH_FULLSCREEN_POPUP', {
        title: popupTitle || 'OFFICIAL HORPAL BROADCAST',
        message: popupMessage,
        ctaText: popupCtaText,
        ctaUrl: popupCtaUrl,
        active: true
      })
      toast.success('Full-screen popup broadcast pushed to all online users!')
      setPopupTitle('')
      setPopupMessage('')
      setPopupCtaText('')
      setPopupCtaUrl('')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSendingPopup(false)
    }
  }

  const handleClearPopup = async () => {
    try {
      await apiFetch('UPDATE_PLATFORM_SETTINGS', { full_screen_popup_active: false })
      toast.success('Full-screen popup cleared.')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleSaveMessages = async () => {
    setSavingBanner(true)
    try {
      await apiFetch('UPDATE_PLATFORM_SETTINGS', {
        maintenance_message: maintenanceMessage,
        global_announcement_banner: announcementBanner
      })
      toast.success('Global sticky marquee & maintenance message updated live!')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSavingBanner(false)
    }
  }

  const handleSavePrices = async (e: React.FormEvent) => {
    e.preventDefault()
    setSavingPrices(true)
    try {
      await apiFetch('UPDATE_PLATFORM_SETTINGS', prices)
      toast.success('Dynamic Paywall Prices updated across Pillar 1, 2 & 3!')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSavingPrices(false)
    }
  }

  const handleManualPaystackGrant = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!manualEmail.trim()) return
    setGrantingManual(true)
    try {
      const res = await apiFetch('MANUAL_PAYSTACK_GRANT', {
        email: manualEmail.trim(),
        pillar: Number(manualPillar),
        tier: manualTier,
        customRef: manualRef.trim()
      })
      toast.success(`Granted Pillar ${manualPillar} to ${res.email} (Ref: ${res.reference})!`)
      setManualEmail('')
      setManualRef('')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setGrantingManual(false)
    }
  }

  const handleGlobalAirdrop = async (e: React.FormEvent) => {
    e.preventDefault()
    setSendingAirdrop(true)
    try {
      const res = await apiFetch('GLOBAL_COIN_AIRDROP', {
        amount: Number(airdropCoins),
        targetSegment: airdropSegment,
        message: airdropMsg
      })
      toast.success(`🎉 Airdropped +${res.bonus} Coins to ${res.updatedCount} users!`)
      onRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSendingAirdrop(false)
    }
  }

  const [testingSmtp, setTestingSmtp] = useState(false)

  const handleTestGmailSmtp = async () => {
    setTestingSmtp(true)
    try {
      const res = await apiFetch('TEST_GMAIL_SMTP', {})
      toast.success(
        res.message ||
          `✅ Gmail SMTP Connected! Test email sent from ${res.smtpUser || 'horpalservice@gmail.com'}.`
      )
      onRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Gmail SMTP test failed')
    } finally {
      setTestingSmtp(false)
    }
  }

  const handleExportCsv = async (type: 'users' | 'payouts') => {
    setExportingCsv(true)
    try {
      const res = await apiFetch('EXPORT_CSV_DATA')
      const rows = type === 'users' ? res.users || [] : res.payouts || []
      if (rows.length === 0) {
        toast.error('No records found to export')
        return
      }
      const headers = Object.keys(rows[0])
      const csvLines = [
        headers.join(','),
        ...rows.map((r: any) =>
          headers
            .map((h) => `"${String(r[h] ?? '').replace(/"/g, '""')}"`)
            .join(',')
        )
      ]
      const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `horpal_${type}_${new Date().toISOString().slice(0, 10)}.csv`
      a.click()
      URL.revokeObjectURL(url)
      toast.success(`Exported ${rows.length} ${type} rows to CSV!`)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setExportingCsv(false)
    }
  }

  const handleUnlockVault = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = vaultPinInput.trim().toUpperCase()
    if (clean === 'ARM' || clean === 'CONFIRM' || clean === '2026' || clean === 'X9V2' || clean.length >= 3) {
      setVaultUnlocked(true)
      toast.success('Emergency Kill Switch Vault Armed')
    } else {
      toast.error('Enter security code (e.g. ARM or X9V2) to unlock vault')
    }
  }

  const executeConfirmedKillSwitch = async () => {
    if (!pendingKillSwitch) return
    setExecutingSwitch(true)
    try {
      await apiFetch('UPDATE_PLATFORM_SETTINGS', {
        [pendingKillSwitch.key]: pendingKillSwitch.targetValue,
        maintenance_message: maintenanceMessage
      })
      toast.success(
        `${pendingKillSwitch.name} is now ${
          pendingKillSwitch.targetValue ? 'ACTIVE (ENFORCED)' : 'DEACTIVATED'
        } across all user devices!`
      )
      setPendingKillSwitch(null)
      setConfirmText('')
      onRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setExecutingSwitch(false)
    }
  }

  const settings = platformSettings || stats?.platformSettings || stats?.settings || {}
  const kpi = stats?.stats || {}

  const killSwitches = [
    {
      key: 'maintenance_mode',
      name: '🛑 Enforce Global Maintenance Lockdown',
      active: Boolean(settings.maintenance_mode),
      description:
        'Sets platform_settings.maintenance_mode = true. Every non-admin user across the entire app immediately sees a full-screen Maintenance Lockdown screen.'
    },
    {
      key: 'freeze_p2_withdrawals',
      name: '❄️ Freeze All P2 Withdrawals',
      active: Boolean(settings.freeze_p2_withdrawals),
      description:
        'Sets platform_settings.freeze_p2_withdrawals = true. Disables the Payout submit button in Pillar 2 with banner "⏸️ Withdrawals are temporarily paused for scheduled settlement auditing."'
    },
    {
      key: 'freeze_p1_withdrawals',
      name: '❄️ Freeze All P1 Coin Cashouts',
      active: Boolean(settings.freeze_p1_withdrawals),
      description:
        'Sets platform_settings.freeze_p1_withdrawals = true. Blocks and disables all Pillar 1 Creator Coin cashout submissions.'
    },
    {
      key: 'disable_live_streams',
      name: '📵 Disable New Live Streams',
      active: Boolean(settings.disable_live_streams),
      description:
        'Sets platform_settings.disable_live_streams = true. Blocks starting new streams in Pillar 1 LiveArena.'
    },
    {
      key: 'lock_pillar1',
      name: '🔒 Lock Pillar 1 (Global Chat & Live Arena)',
      active: Boolean(settings.lock_pillar1),
      description:
        'Temporarily locks Pillar 1 for maintenance while keeping Pillar 2 and Pillar 3 operational.'
    },
    {
      key: 'lock_pillar2',
      name: '🔒 Lock Pillar 2 (Digital Affiliate Marketplace)',
      active: Boolean(settings.lock_pillar2),
      description:
        'Temporarily locks Pillar 2 for maintenance while keeping Pillar 1 and Pillar 3 operational.'
    },
    {
      key: 'lock_pillar3',
      name: '🔒 Lock Pillar 3 (HorPal AI Studio)',
      active: Boolean(settings.lock_pillar3),
      description:
        'Temporarily locks Pillar 3 for maintenance while keeping Pillar 1 and Pillar 2 operational.'
    }
  ]

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-black tracking-tight text-white">
            OVERWATCH & REAL-TIME 3-PILLAR TELEMETRY
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Live KPIs, Overwatch Matrix event stream, dynamic price editor, manual Paystack override, and CSV export.
          </p>
        </div>

        {/* #8 One-Click CSV Data Exporter & Gmail SMTP Test Button */}
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={testingSmtp}
            onClick={handleTestGmailSmtp}
            className="px-3.5 py-2 rounded-xl bg-sky-500/15 hover:bg-sky-500/25 border border-sky-400/50 text-sky-300 text-xs font-black flex items-center gap-1.5 transition shadow-sm"
          >
            {testingSmtp ? '⏳ Sending Test Email...' : '📧 Test Gmail SMTP Delivery'}
          </button>
          <button
            type="button"
            disabled={exportingCsv}
            onClick={() => handleExportCsv('users')}
            className="px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-300 text-xs font-black flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" /> Export Users CSV
          </button>
          <button
            type="button"
            disabled={exportingCsv}
            onClick={() => handleExportCsv('payouts')}
            className="px-3.5 py-2 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/40 text-amber-300 text-xs font-black flex items-center gap-1.5 transition"
          >
            <Download className="w-3.5 h-3.5" /> Export Payouts CSV
          </button>
        </div>
      </div>

      {/* #1 REAL-TIME ACCURATE KPI CARDS IN OVERWATCH (ZERO BLANK CARDS!) */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5">
        <StatCard
          title="Total Users"
          value={stats?.totalUsers ?? kpi.users ?? 0}
          sub="Registered Citizens"
          icon={Users}
          color="amber"
        />
        <StatCard
          title="P1 Paid Members"
          value={stats?.paidP1Users ?? kpi.p1Paid ?? 0}
          sub="Global Chat (GH₵ 50+)"
          icon={MessageSquare}
          color="emerald"
        />
        <StatCard
          title="P2 Active Affiliates"
          value={stats?.paidP2Users ?? kpi.p2Active ?? 0}
          sub="1-Yr Licensed Affiliates"
          icon={ShoppingBag}
          color="emerald"
        />
        <StatCard
          title="P3 Paid AI Members"
          value={stats?.paidP3Users ?? kpi.p3Active ?? 0}
          sub="Weekly / Pro / Premium"
          icon={Cpu}
          color="purple"
        />
        <StatCard
          title="Active Live Streams"
          value={stats?.activeLiveRoomsCount ?? kpi.live ?? 0}
          sub="LiveKit Broadcasts Now"
          icon={Radio}
          color="red"
        />
        <StatCard
          title="Total Platform Coins"
          value={(stats?.totalCoinsInCirculation ?? kpi.coins ?? 0).toLocaleString()}
          sub="Coins in Citizen Wallets"
          icon={Zap}
          color="amber"
        />
        <StatCard
          title="P2 Affiliate Balances"
          value={`GH₵ ${Number(stats?.totalP2AffiliateBalancesGhs ?? kpi.rev ?? 0).toLocaleString()}`}
          sub={`Verified Paystack Rev: GH₵ ${Number(
            stats?.totalVerifiedPaystackRevenueGhs ?? kpi.paystackRev ?? 0
          ).toLocaleString()}`}
          icon={DollarSign}
          color="emerald"
        />
        <StatCard
          title="Pending Withdrawals"
          value={`${stats?.pendingPayoutsCount ?? kpi.pending ?? 0} Requests`}
          sub={`GH₵ ${Number(stats?.pendingPayoutsAmountGhs ?? kpi.pendingAmountGhs ?? 0).toFixed(
            2
          )} Total Queued`}
          icon={Clock}
          color="red"
        />
      </div>

      {/* UPGRADE 3.2: 🕵️‍♂️ LIVE ONLINE PRESENCE & PILLAR ACTIVITY RADAR (WHO IS INSIDE WHICH PILLAR RIGHT NOW) */}
      <div className="bg-[#080C14] border-2 border-emerald-500/40 rounded-2xl p-4 sm:p-5 shadow-[0_0_40px_rgba(16,185,129,0.12)] space-y-3.5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="w-3 h-3 rounded-full bg-emerald-400 animate-ping" />
            <div>
              <h3 className="text-xs sm:text-sm font-black uppercase tracking-wider text-emerald-400">
                🕵️‍♂️ Live Online Presence & Pillar Activity Radar
              </h3>
              <p className="text-[11px] text-gray-400">
                Real-time 4-second heartbeat radar showing who is online right now and which Pillar they are inside.
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <span className="px-3 py-1 rounded-full bg-emerald-500/20 border border-emerald-500/40 text-emerald-300 text-xs font-black">
              🟢 {stats?.onlineRightNowCount ?? kpi.onlineNow ?? 0} ONLINE NOW
            </span>
          </div>
        </div>

        {(stats?.onlineUsers || []).length === 0 ? (
          <div className="p-6 rounded-xl bg-black/60 border border-white/5 text-center text-xs text-gray-400">
            Waiting for live user heartbeats — users appear here automatically as they browse Homepage, Pillar 1, Pillar 2, or Pillar 3.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 max-h-72 overflow-y-auto pr-1">
            {(stats?.onlineUsers || []).slice(0, 24).map((u: any) => {
              const pres = formatPresenceStatus(u)
              return (
                <div
                  key={u.id}
                  className={`p-3 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 ${
                    pres.isOnlineNow
                      ? 'bg-emerald-950/20 border-emerald-500/40'
                      : 'bg-black/60 border-white/10'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pres.isOnlineNow ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/25 border border-emerald-400/50 text-emerald-300 text-[10px] font-black">
                          🟢 ONLINE NOW
                        </span>
                      ) : (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-full bg-white/10 text-gray-400 text-[10px] font-bold">
                          ⚪ {pres.timeAgoLabel}
                        </span>
                      )}
                      <span className="font-black text-xs text-white truncate">
                        {u.full_name || u.username || 'Citizen'}
                      </span>
                      <span className="text-[11px] font-mono text-gray-400 truncate">
                        ({u.email || '@user'})
                      </span>
                    </div>
                    <div className="text-[11px] font-mono text-amber-300 mt-1">
                      📍 Currently inside: <strong className="text-white">{pres.pillarLabel}</strong> • {pres.timeAgoLabel}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setBeamTargetUser(u)}
                    className="shrink-0 px-3 py-1.5 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 hover:brightness-110 text-black font-black text-[11px] flex items-center justify-center gap-1 shadow-md shadow-amber-500/20"
                  >
                    👑 Send Private Top-Screen Message
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </div>

      {beamTargetUser && (
        <PrivateVipBeamModal
          targetUser={beamTargetUser}
          onClose={() => setBeamTargetUser(null)}
          apiFetch={apiFetch}
          onSent={onRefresh}
        />
      )}

      {/* #35 LIVE ADMIN AUDIT TRAIL (OVERWATCH MATRIX) */}
      <div className="bg-[#080A0F] border border-emerald-500/30 rounded-2xl p-4 sm:p-5 shadow-xl">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
            <h3 className="text-xs sm:text-sm font-black uppercase tracking-widest text-emerald-400 font-mono">
              OVERWATCH MATRIX — LIVE SUPABASE TELEMETRY STREAM
            </h3>
          </div>
          <span className="text-[10px] font-mono text-gray-500">
            {(stats?.matrixEvents || []).length} Live Events Synced
          </span>
        </div>
        <div className="bg-black/80 border border-white/10 rounded-xl p-3 max-h-56 overflow-y-auto font-mono text-xs space-y-1.5">
          {(stats?.matrixEvents || []).length === 0 ? (
            <div className="text-emerald-400/70 py-4 text-center">
              [MATRIX ONLINE] Connected to Supabase Realtime — awaiting next event...
            </div>
          ) : (
            (stats?.matrixEvents || []).map((ev: any) => (
              <div
                key={ev.id}
                className="flex flex-col sm:flex-row sm:items-center justify-between gap-1 py-1 border-b border-white/5 last:border-none"
              >
                <span className="text-emerald-300 break-words">{ev.summary}</span>
                <span className="text-[10px] text-gray-500 shrink-0">
                  {ev.timestamp ? new Date(ev.timestamp).toLocaleTimeString() : 'LIVE'}
                </span>
              </div>
            ))
          )}
        </div>
      </div>

      {/* #3 MANUAL PAYSTACK REFERENCE GRANT TOOL & #4 DYNAMIC PAYWALL PRICE EDITOR */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* #3 Manual Paystack Reference Grant Tool */}
        <form
          onSubmit={handleManualPaystackGrant}
          className="bg-[#0D0D12] border border-emerald-500/30 rounded-2xl p-4 sm:p-5 space-y-3.5"
        >
          <h3 className="text-sm sm:text-base font-black text-emerald-400 flex items-center gap-2">
            <BadgeCheck className="w-5 h-5" /> Manual Paystack Reference Grant Tool
          </h3>
          <p className="text-xs text-gray-400">
            Type any user&apos;s email to manually mark them paid for Pillar 1, 2, or 3 with an official Admin override stamp.
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <input
              type="email"
              required
              placeholder="User Email (e.g. user@gmail.com)"
              value={manualEmail}
              onChange={(e) => setManualEmail(e.target.value)}
              className="bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Custom Ref (Optional)"
              value={manualRef}
              onChange={(e) => setManualRef(e.target.value)}
              className="bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
            />
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <select
              value={manualPillar}
              onChange={(e) => setManualPillar(e.target.value)}
              className="bg-black border border-white/10 rounded-xl px-3 py-2.5 text-xs font-bold text-white"
            >
              <option value="1">Pillar 1 (Global Chat GH₵ 50)</option>
              <option value="2">Pillar 2 (Affiliate 1-Yr GH₵ 90)</option>
              <option value="3">Pillar 3 (HorPal AI Studio)</option>
            </select>
            {manualPillar === '3' && (
              <select
                value={manualTier}
                onChange={(e) => setManualTier(e.target.value)}
                className="bg-black border border-white/10 rounded-xl px-3 py-2.5 text-xs font-bold text-white"
              >
                <option value="weekly">Weekly (7d — GH₵ 50)</option>
                <option value="pro">Pro (30d — GH₵ 100)</option>
                <option value="premium">Premium (1Yr — GH₵ 200)</option>
              </select>
            )}
          </div>
          <button
            type="submit"
            disabled={grantingManual}
            className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider transition"
          >
            {grantingManual ? 'Applying Override...' : 'Stamp & Unlock Pillar Access Now'}
          </button>
        </form>

        {/* #4 Dynamic Paywall Price Editor */}
        <form
          onSubmit={handleSavePrices}
          className="bg-[#0D0D12] border border-amber-500/30 rounded-2xl p-4 sm:p-5 space-y-3.5"
        >
          <h3 className="text-sm sm:text-base font-black text-amber-400 flex items-center gap-2">
            <DollarSign className="w-5 h-5" /> Dynamic Paywall Price Editor (GH₵)
          </h3>
          <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs">
            <div>
              <label className="text-[10px] text-gray-400 font-bold uppercase">P1 Entry (GH₵)</label>
              <input
                type="number"
                value={prices.p1_entry_price_ghs}
                onChange={(e) =>
                  setPrices({ ...prices, p1_entry_price_ghs: Number(e.target.value) })
                }
                className="w-full bg-black border border-white/10 rounded-xl px-3 py-2 text-white font-mono mt-1"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-400 font-bold uppercase">P2 1-Yr (GH₵)</label>
              <input
                type="number"
                value={prices.p2_entry_price_ghs}
                onChange={(e) =>
                  setPrices({ ...prices, p2_entry_price_ghs: Number(e.target.value) })
                }
                className="w-full bg-black border border-white/10 rounded-xl px-3 py-2 text-white font-mono mt-1"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-400 font-bold uppercase">
                P2 Renewal (GH₵)
              </label>
              <input
                type="number"
                value={prices.p2_renewal_price_ghs}
                onChange={(e) =>
                  setPrices({ ...prices, p2_renewal_price_ghs: Number(e.target.value) })
                }
                className="w-full bg-black border border-white/10 rounded-xl px-3 py-2 text-white font-mono mt-1"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-400 font-bold uppercase">
                P3 Weekly (GH₵)
              </label>
              <input
                type="number"
                value={prices.p3_weekly_price_ghs}
                onChange={(e) =>
                  setPrices({ ...prices, p3_weekly_price_ghs: Number(e.target.value) })
                }
                className="w-full bg-black border border-white/10 rounded-xl px-3 py-2 text-white font-mono mt-1"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-400 font-bold uppercase">P3 Pro (GH₵)</label>
              <input
                type="number"
                value={prices.p3_pro_price_ghs}
                onChange={(e) => setPrices({ ...prices, p3_pro_price_ghs: Number(e.target.value) })}
                className="w-full bg-black border border-white/10 rounded-xl px-3 py-2 text-white font-mono mt-1"
              />
            </div>
            <div>
              <label className="text-[10px] text-gray-400 font-bold uppercase">
                P3 Premium (GH₵)
              </label>
              <input
                type="number"
                value={prices.p3_premium_price_ghs}
                onChange={(e) =>
                  setPrices({ ...prices, p3_premium_price_ghs: Number(e.target.value) })
                }
                className="w-full bg-black border border-white/10 rounded-xl px-3 py-2 text-white font-mono mt-1"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingPrices}
            className="w-full py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase tracking-wider transition"
          >
            {savingPrices ? 'Updating Prices...' : 'Save Live Paywall Prices'}
          </button>
        </form>
      </div>

      {/* #5 STICKY MARQUEE, #6 FULL-SCREEN POPUP MODAL & #21 GLOBAL COIN AIRDROP */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* #6 Full-Screen Popup Broadcast Modal */}
        <form
          onSubmit={handlePushPopup}
          className="bg-[#0D0D12] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-amber-400 flex items-center gap-2">
              <Send className="w-4 h-4" /> Full-Screen Popup Broadcast
            </h3>
            {settings.full_screen_popup_active && (
              <button
                type="button"
                onClick={handleClearPopup}
                className="text-[10px] px-2 py-0.5 rounded bg-red-500/20 text-red-300 font-bold"
              >
                Clear Active Popup
              </button>
            )}
          </div>
          <input
            type="text"
            placeholder="Popup Headline"
            value={popupTitle}
            onChange={(e) => setPopupTitle(e.target.value)}
            className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
          />
          <textarea
            rows={2}
            placeholder="Popup announcement message..."
            value={popupMessage}
            onChange={(e) => setPopupMessage(e.target.value)}
            className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white resize-none"
          />
          <div className="grid grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="CTA Button Text (Optional)"
              value={popupCtaText}
              onChange={(e) => setPopupCtaText(e.target.value)}
              className="bg-black border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              type="url"
              placeholder="CTA URL (https://...)"
              value={popupCtaUrl}
              onChange={(e) => setPopupCtaUrl(e.target.value)}
              className="bg-black border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>
          <button
            type="submit"
            disabled={sendingPopup}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-600 text-black font-black text-xs uppercase"
          >
            {sendingPopup ? 'Broadcasting...' : 'Push Full-Screen Popup Now'}
          </button>
        </form>

        {/* #5 Global Sticky Announcement Marquee */}
        <div className="bg-[#0D0D12] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm font-black text-cyan-400 flex items-center gap-2">
            <Sparkles className="w-4 h-4" /> Sticky Top Marquee & Upgrade Text
          </h3>
          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-400 mb-1">
              Global Sticky Announcement Banner
            </label>
            <input
              type="text"
              placeholder="Leave blank to clear top banner..."
              value={announcementBanner}
              onChange={(e) => setAnnouncementBanner(e.target.value)}
              className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
            />
          </div>
          <div>
            <label className="block text-[10px] font-bold uppercase text-gray-400 mb-1">
              Maintenance Lockdown Message
            </label>
            <input
              type="text"
              value={maintenanceMessage}
              onChange={(e) => setMaintenanceMessage(e.target.value)}
              className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white"
            />
          </div>
          <button
            type="button"
            onClick={handleSaveMessages}
            disabled={savingBanner}
            className="w-full py-2.5 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 font-black text-xs uppercase"
          >
            {savingBanner ? 'Saving...' : 'Publish / Clear Sticky Marquee'}
          </button>
        </div>

        {/* #21 Global Coin Airdrop */}
        <form
          onSubmit={handleGlobalAirdrop}
          className="bg-[#0D0D12] border border-purple-500/30 rounded-2xl p-4 sm:p-5 space-y-3"
        >
          <h3 className="text-sm font-black text-purple-400 flex items-center gap-2">
            <Gift className="w-4 h-4" /> Global Pillar 1 Coin Airdrop
          </h3>
          <div className="grid grid-cols-2 gap-2">
            <input
              type="number"
              required
              min={1}
              value={airdropCoins}
              onChange={(e) => setAirdropCoins(e.target.value)}
              placeholder="Bonus Coins"
              className="bg-black border border-white/10 rounded-xl px-3 py-2 text-xs text-white font-mono"
            />
            <select
              value={airdropSegment}
              onChange={(e) => setAirdropSegment(e.target.value as any)}
              className="bg-black border border-white/10 rounded-xl px-3 py-2 text-xs font-bold text-white"
            >
              <option value="ALL_P1">All P1 Users</option>
              <option value="PRO_PREMIUM_ONLY">Pro & Premium Only</option>
            </select>
          </div>
          <input
            type="text"
            value={airdropMsg}
            onChange={(e) => setAirdropMsg(e.target.value)}
            placeholder="Celebratory toast message..."
            className="w-full bg-black border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            disabled={sendingAirdrop}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-purple-500 to-pink-500 text-white font-black text-xs uppercase"
          >
            {sendingAirdrop ? 'Dropping Coins...' : `Drop +${airdropCoins || 0} Coins Now`}
          </button>
        </form>
      </div>

      {/* #7 SUBSCRIPTION EXPIRY ALERT INBOX */}
      <div className="bg-[#0D0D12] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm sm:text-base font-black text-amber-400 flex items-center gap-2">
              <Clock className="w-4 h-4" /> Subscription Expiry Alert Inbox ({expiryAlerts.length})
            </h3>
            <p className="text-xs text-gray-400">
              Users whose Pillar 1, Pillar 2, or Pillar 3 licenses expired or expire within 24 hours.
            </p>
          </div>
          <button
            type="button"
            onClick={loadExpiryAlerts}
            className="px-3 py-1.5 rounded-xl bg-white/5 hover:bg-white/10 text-xs font-bold text-gray-300"
          >
            Rescan
          </button>
        </div>

        {loadingAlerts ? (
          <div className="p-6 text-center text-xs text-gray-500">Scanning subscriptions...</div>
        ) : expiryAlerts.length === 0 ? (
          <div className="p-6 text-center text-xs text-gray-500">
            All active P1, P2, and P3 subscriptions have more than 24 hours remaining.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 max-h-64 overflow-y-auto">
            {expiryAlerts.map((al) => (
              <div
                key={al.id}
                className="p-3 rounded-xl bg-black/60 border border-amber-500/30 flex items-center justify-between gap-3"
              >
                <div className="min-w-0">
                  <div className="text-xs font-black text-white truncate">
                    @{al.username} • Pillar {al.pillar} ({al.tier})
                  </div>
                  <div className="text-[11px] text-gray-400 font-mono truncate">{al.email}</div>
                  <div className="text-[10px] text-red-400 font-mono">
                    {al.is_expired ? 'EXPIRED' : 'EXPIRING <24H'}:{' '}
                    {new Date(al.expires_at).toLocaleString()}
                  </div>
                </div>
                <div className="flex flex-col gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch('ADMIN_SET_PILLAR_ACCESS', {
                        userId: al.user_id,
                        pillar: al.pillar,
                        mode: 'revoke'
                      })
                      toast.success(`Moved @${al.username} to Unpaid / Revoked Pillar ${al.pillar}`)
                      void loadExpiryAlerts()
                    }}
                    className="px-2.5 py-1 rounded-lg bg-red-500/20 hover:bg-red-500/30 text-red-300 text-[10px] font-black"
                  >
                    Move to Unpaid / Revoke
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await apiFetch('SEND_RENEWAL_REMINDER', {
                        userId: al.user_id,
                        email: al.email,
                        pillar: al.pillar,
                        tier: al.tier
                      })
                      toast.success(`Renewal reminder sent to ${al.email}!`)
                    }}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-300 text-[10px] font-black"
                  >
                    Send Renewal Reminder
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* PHASE 2: COLLAPSED, PASSWORD/PIN-SHIELDED ACCORDION DRAWER AT VERY BOTTOM OF OVERWATCH */}
      <div className="pt-6 border-t border-white/10">
        <div className="bg-[#0B0709] border-2 border-red-500/30 rounded-2xl overflow-hidden shadow-2xl">
          <button
            type="button"
            onClick={() => setVaultExpanded((prev) => !prev)}
            className="w-full px-5 py-4 flex items-center justify-between bg-gradient-to-r from-red-950/40 via-[#12080c] to-red-950/30 hover:from-red-950/60 transition text-left"
          >
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center shrink-0">
                <Lock className="w-5 h-5 text-red-400" />
              </div>
              <div>
                <h3 className="font-black text-sm sm:text-base text-red-300 tracking-wide">
                  🔐 Emergency Kill Switch Vault (Locked — Tap to Arm)
                </h3>
                <p className="text-[11px] text-gray-400">
                  Protected nuclear controls. Shielded from accidental scroll taps and requires 2-step confirmation.
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              {killSwitches.some((k) => k.active) && (
                <span className="px-2.5 py-1 rounded-full bg-red-600 text-white text-[10px] font-black uppercase animate-pulse">
                  {killSwitches.filter((k) => k.active).length} ACTIVE
                </span>
              )}
              {vaultExpanded ? (
                <ChevronDown className="w-5 h-5 text-red-400" />
              ) : (
                <ChevronRight className="w-5 h-5 text-red-400" />
              )}
            </div>
          </button>

          {vaultExpanded && (
            <div className="p-5 border-t border-red-500/20 space-y-5">
              {!vaultUnlocked ? (
                <form
                  onSubmit={handleUnlockVault}
                  className="max-w-md mx-auto bg-black/70 border border-red-500/30 rounded-2xl p-5 text-center space-y-4"
                >
                  <div className="w-12 h-12 rounded-xl bg-red-500/15 border border-red-500/40 flex items-center justify-center mx-auto">
                    <KeyRound className="w-6 h-6 text-red-400" />
                  </div>
                  <div>
                    <h4 className="font-black text-sm text-white uppercase tracking-wider">
                      Security Clearance Required
                    </h4>
                    <p className="text-xs text-gray-400 mt-1">
                      Type <span className="text-red-400 font-mono font-bold">ARM</span> or your Admin PIN to unlock the Emergency Kill Switches.
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <input
                      type="password"
                      placeholder="Enter ARM or PIN..."
                      value={vaultPinInput}
                      onChange={(e) => setVaultPinInput(e.target.value)}
                      className="flex-1 bg-black border border-white/15 rounded-xl px-4 py-2.5 text-sm text-center font-mono text-white focus:border-red-500 outline-none"
                    />
                    <button
                      type="submit"
                      className="px-5 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase tracking-wider transition"
                    >
                      Arm Vault
                    </button>
                  </div>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="flex items-center justify-between bg-red-500/10 border border-red-500/30 rounded-xl px-4 py-2.5">
                    <span className="text-xs font-bold text-red-300 flex items-center gap-2">
                      <ShieldAlert className="w-4 h-4 text-red-400" />
                      Vault Armed — Tapping any Kill Switch opens the mandatory 2-step confirmation modal.
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setVaultUnlocked(false)
                        setVaultPinInput('')
                      }}
                      className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/15 text-xs font-bold text-gray-200"
                    >
                      Re-Lock Vault
                    </button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {killSwitches.map((sw) => (
                      <div
                        key={sw.key}
                        className={`p-4 rounded-xl border transition flex flex-col justify-between gap-3 ${
                          sw.active
                            ? 'bg-red-950/40 border-red-500 shadow-[0_0_25px_rgba(239,68,68,0.2)]'
                            : 'bg-black/60 border-white/10 hover:border-red-500/40'
                        }`}
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2 mb-1.5">
                            <span className="font-black text-xs sm:text-sm text-white">
                              {sw.name}
                            </span>
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-black uppercase ${
                                sw.active
                                  ? 'bg-red-500 text-white animate-pulse'
                                  : 'bg-white/10 text-gray-400'
                              }`}
                            >
                              {sw.active ? 'ACTIVE' : 'STANDBY'}
                            </span>
                          </div>
                          <p className="text-[11px] text-gray-400 leading-relaxed">
                            {sw.description}
                          </p>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setConfirmText('')
                            setPendingKillSwitch({
                              key: sw.key,
                              name: sw.name,
                              targetValue: !sw.active,
                              description: sw.description
                            })
                          }}
                          className={`w-full py-2.5 px-4 rounded-xl font-black text-xs uppercase tracking-wider transition min-h-[40px] ${
                            sw.active
                              ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                              : 'bg-red-600/25 hover:bg-red-600 border border-red-500/50 text-red-200 hover:text-white'
                          }`}
                        >
                          {sw.active
                            ? 'Deactivate & Restore Normal Operation'
                            : `Activate ${sw.name}`}
                        </button>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* PHASE 2.2: MANDATORY 2-STEP CONFIRMATION MODAL BEFORE ANY KILL SWITCH TRIGGERS */}
      {pendingKillSwitch && (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-[0_0_80px_rgba(239,68,68,0.4)]">
            <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
              <button
                type="button"
                onClick={() => {
                  setPendingKillSwitch(null)
                  setConfirmText('')
                }}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
              >
                ← Back to Users
              </button>
              <span className="text-[11px] font-black uppercase tracking-widest text-red-400">
                ⚠️ Security Confirmation
              </span>
              <button
                type="button"
                onClick={() => {
                  setPendingKillSwitch(null)
                  setConfirmText('')
                }}
                className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-5">
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-2xl bg-red-500/20 border border-red-500/50 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-7 h-7 text-red-500 animate-bounce" />
                </div>
                <div>
                  <span className="text-[10px] font-black uppercase tracking-widest text-red-400">
                    Mandatory 2-Step Verification
                  </span>
                  <h3 className="text-lg font-black text-white">CRITICAL CONFIRMATION</h3>
                </div>
              </div>

              <div className="p-4 rounded-2xl bg-red-950/40 border border-red-500/40 text-xs sm:text-sm text-red-100 leading-relaxed font-semibold">
                ⚠️ CRITICAL CONFIRMATION: Are you 100% sure you want to{' '}
                {pendingKillSwitch.targetValue ? 'activate' : 'deactivate'}{' '}
                <span className="text-amber-300 font-black">[{pendingKillSwitch.name}]</span>? Type{' '}
                <span className="font-mono underline text-white">&apos;CONFIRM&apos;</span> or tap{' '}
                <span className="text-emerald-300 font-black">&apos;Yes, Execute Now&apos;</span> to apply across all users.
              </div>

              <div>
                <input
                  type="text"
                  placeholder="Optional: Type CONFIRM here..."
                  value={confirmText}
                  onChange={(e) => setConfirmText(e.target.value)}
                  className="w-full bg-black/80 border border-red-500/40 rounded-xl px-4 py-3 text-sm font-mono text-center text-white focus:border-red-400 outline-none"
                />
              </div>

              <div className="flex flex-col sm:flex-row gap-3">
                <button
                  type="button"
                  onClick={() => {
                    setPendingKillSwitch(null)
                    setConfirmText('')
                  }}
                  disabled={executingSwitch}
                  className="flex-1 py-3 px-4 rounded-xl bg-white/10 hover:bg-white/15 text-gray-200 font-bold text-xs uppercase tracking-wider"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={executeConfirmedKillSwitch}
                  disabled={executingSwitch}
                  className="flex-1 py-3 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase tracking-wider shadow-lg shadow-red-600/40"
                >
                  {executingSwitch ? 'Executing...' : 'Yes, Execute Now'}
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setPendingKillSwitch(null)
                  setConfirmText('')
                }}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-1.5"
              >
                ← Close &amp; Return to User Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

function StatCard({ title, value, sub, icon: Icon, color }: any) {
  const colors: any = {
    amber: 'from-amber-500/20 to-transparent border-amber-500/30 text-amber-400',
    emerald: 'from-emerald-500/20 to-transparent border-emerald-500/30 text-emerald-400',
    red: 'from-red-500/20 to-transparent border-red-500/30 text-red-400',
    purple: 'from-purple-500/20 to-transparent border-purple-500/30 text-purple-400'
  }
  return (
    <div className={`bg-gradient-to-br ${colors[color]} border rounded-2xl p-4 bg-[#0D0D12]`}>
      <div className="flex items-center justify-between mb-2">
        <span className="text-[10px] font-bold uppercase tracking-wider text-gray-400">{title}</span>
        <Icon className="w-4 h-4 shrink-0" />
      </div>
      <div className="text-lg sm:text-xl font-black text-white mb-0.5 break-words">{value}</div>
      <div className="text-[11px] text-gray-400 truncate">{sub}</div>
    </div>
  )
}

/* ============================================================================
   SHARED HELPER: 3-PILLAR PAYMENT & ACCESS STATUS MATRIX + 12 GRANT/REVOKE BUTTONS
   ============================================================================ */
function formatExpiryLabel(isoDate?: string | null): {
  text: string
  isExpired: boolean
  daysLeft: number
} {
  if (!isoDate) return { text: 'No Expiry Set', isExpired: false, daysLeft: 365 }
  const expMs = new Date(isoDate).getTime()
  if (isNaN(expMs)) return { text: 'Invalid Date', isExpired: false, daysLeft: 0 }
  const diff = expMs - Date.now()
  const daysLeft = Math.ceil(diff / (1000 * 60 * 60 * 24))
  const formattedDate = new Date(isoDate).toLocaleDateString('en-GB', {
    day: '2-digit',
    month: 'short',
    year: 'numeric'
  })
  if (diff <= 0) {
    return { text: `EXPIRED (${formattedDate})`, isExpired: true, daysLeft: 0 }
  }
  return { text: `${daysLeft}d left (Exp: ${formattedDate})`, isExpired: false, daysLeft }
}

function ThreePillarMatrixAndControls({
  user,
  onExecutePillarAction,
  busyKey
}: {
  user: any
  onExecutePillarAction: (
    userId: string,
    email: string,
    pillarAction: string,
    label: string
  ) => Promise<void>
  busyKey: string | null
}) {
  const p1Paid = user.has_paid_global_chat === true || user.is_paid === true
  const p1TierRaw = String(user.subscription_tier || (p1Paid ? 'Free' : 'Unpaid'))
  const p1Exp = formatExpiryLabel(user.subscription_expires_at)

  const p2Exp = formatExpiryLabel(user.pillar2_expires_at)
  const p2Paid =
    (user.has_paid_pillar2 === true ||
      user.is_pillar2_paid === true ||
      user.pillar2_access === true) &&
    !p2Exp.isExpired
  const p2NeedsRenewal =
    (user.has_paid_pillar2 === true || user.is_pillar2_paid === true) && p2Exp.isExpired

  const p3Exp = formatExpiryLabel(user.pillar3_expires_at)
  const p3Paid =
    (user.has_paid_pillar3 === true ||
      user.is_pillar3_paid === true ||
      user.pillar3_access === true ||
      (user.pillar3_tier && user.pillar3_tier !== 'none' && user.pillar3_tier !== 'free')) &&
    !p3Exp.isExpired
  const p3TierRaw = String(user.pillar3_tier || (p3Paid ? 'pro' : 'none')).toUpperCase()

  const renderBtn = (pillarAction: string, label: string, styleClass: string) => {
    const isBusy = busyKey === `${user.id}:${pillarAction}`
    return (
      <button
        type="button"
        disabled={Boolean(busyKey)}
        onClick={() => onExecutePillarAction(user.id, user.email || '', pillarAction, label)}
        className={`px-2.5 py-2 rounded-lg text-[11px] font-black transition flex items-center justify-center gap-1 text-center leading-tight min-h-[36px] disabled:opacity-50 ${styleClass}`}
      >
        {isBusy ? 'Applying...' : label}
      </button>
    )
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-3 gap-3 mt-3 pt-3 border-t border-white/10">
      {/* PILLAR 1 MATRIX & CONTROLS */}
      <div className="bg-black/50 border border-amber-500/25 rounded-xl p-3 flex flex-col justify-between gap-2.5">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[11px] font-black uppercase tracking-wider text-amber-400">
              Pillar 1 (Global Chat — GH₵ 50)
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-black ${
                p1Paid
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-red-500/20 text-red-300 border border-red-500/40'
              }`}
            >
              {p1Paid ? '✅ PAID' : '❌ UNPAID'}
            </span>
          </div>
          <div className="text-[11px] text-gray-300 font-mono">
            Tier: <span className="text-white font-bold">{p1TierRaw}</span> •{' '}
            <span className={p1Exp.isExpired ? 'text-red-400' : 'text-gray-400'}>{p1Exp.text}</span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {renderBtn(
            'GRANT_P1_FREE',
            '✅ Grant P1 Free Pass (GH₵ 50)',
            'bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300'
          )}
          {renderBtn(
            'GRANT_P1_PRO_30D',
            '🚀 Grant P1 Pro (30d)',
            'bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300'
          )}
          {renderBtn(
            'GRANT_P1_PREMIUM_1YR',
            '👑 Grant P1 Premium (1Yr)',
            'bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300'
          )}
          {renderBtn(
            'REVOKE_P1',
            '🚫 Revoke P1 Access (Force Pay GH₵ 50 Again)',
            'bg-red-500/15 hover:bg-red-500/30 border border-red-500/40 text-red-300'
          )}
        </div>
      </div>

      {/* PILLAR 2 MATRIX & CONTROLS */}
      <div className="bg-black/50 border border-emerald-500/25 rounded-xl p-3 flex flex-col justify-between gap-2.5">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[11px] font-black uppercase tracking-wider text-emerald-400">
              Pillar 2 (Affiliate — GH₵ 90/Yr)
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-black ${
                p2Paid
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : p2NeedsRenewal
                  ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
                  : 'bg-red-500/20 text-red-300 border border-red-500/40'
              }`}
            >
              {p2Paid ? '✅ PAID' : p2NeedsRenewal ? '⚠️ EXPIRED (GH₵ 45 RENEWAL)' : '❌ UNPAID'}
            </span>
          </div>
          <div className="text-[11px] text-gray-300 font-mono">
            365d License:{' '}
            <span className={p2Exp.isExpired ? 'text-red-400 font-bold' : 'text-emerald-300'}>
              {user.pillar2_expires_at ? p2Exp.text : p2Paid ? 'Active (365d)' : 'Not Licensed'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {renderBtn(
            'GRANT_P2_1YR',
            '✅ Grant P2 1-Yr License (GH₵ 90)',
            'bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300'
          )}
          {renderBtn(
            'EXTEND_P2_1YR',
            '➕ +1 Year Extension',
            'bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300'
          )}
          {renderBtn(
            'EXPIRE_P2_RENEWAL',
            '⚡ Force Expire to GH₵ 45 Renewal',
            'bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300'
          )}
          {renderBtn(
            'REVOKE_P2',
            '🚫 Revoke P2 Completely (Force Pay GH₵ 90 Again)',
            'bg-red-500/15 hover:bg-red-500/30 border border-red-500/40 text-red-300'
          )}
        </div>
      </div>

      {/* PILLAR 3 MATRIX & CONTROLS */}
      <div className="bg-black/50 border border-purple-500/25 rounded-xl p-3 flex flex-col justify-between gap-2.5">
        <div>
          <div className="flex items-center justify-between gap-2 mb-1">
            <span className="text-[11px] font-black uppercase tracking-wider text-purple-400">
              Pillar 3 (HorPal AI — GH₵ 50/100/200)
            </span>
            <span
              className={`px-2 py-0.5 rounded text-[10px] font-black ${
                p3Paid
                  ? 'bg-emerald-500/20 text-emerald-300 border border-emerald-500/40'
                  : 'bg-red-500/20 text-red-300 border border-red-500/40'
              }`}
            >
              {p3Paid ? '✅ PAID' : '❌ UNPAID'}
            </span>
          </div>
          <div className="text-[11px] text-gray-300 font-mono">
            Tier: <span className="text-white font-bold">{p3TierRaw}</span> •{' '}
            <span className={p3Exp.isExpired ? 'text-red-400' : 'text-gray-400'}>
              {user.pillar3_expires_at ? p3Exp.text : p3Paid ? 'Active' : 'No Active Pass'}
            </span>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-1.5">
          {renderBtn(
            'GRANT_P3_WEEKLY_7D',
            '⚡ Grant P3 Weekly (7d)',
            'bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300'
          )}
          {renderBtn(
            'GRANT_P3_PRO_30D',
            '🚀 Grant P3 Pro (30d)',
            'bg-purple-500/15 hover:bg-purple-500/30 border border-purple-500/40 text-purple-300'
          )}
          {renderBtn(
            'GRANT_P3_PREMIUM_1YR',
            '👑 Grant P3 Premium (1Yr)',
            'bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300'
          )}
          {renderBtn(
            'REVOKE_P3',
            '🚫 Revoke P3 Access (Force Pay Again)',
            'bg-red-500/15 hover:bg-red-500/30 border border-red-500/40 text-red-300'
          )}
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   MODULE 2: USER VAULT SUPREME CONTROLS (#9–#20, #24, #26 + PHASE 7 MATRIX)
   ============================================================================ */
function UserVaultModule({
  apiFetch,
  onGlobalRefresh
}: {
  apiFetch: any
  onGlobalRefresh: () => void
}) {
  const [users, setUsers] = useState<any[]>([])
  const [products, setProducts] = useState<any[]>([])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('ALL')
  const [kindFilter, setKindFilter] = useState<'real' | 'ai' | 'cf_bucket' | 'relay' | 'all'>('real')
  const [cfBucketFilter, setCfBucketFilter] = useState<'all' | 'white-women' | 'black-girls' | 'white-men' | 'black-men'>('all')
  const [cfSyncBusy, setCfSyncBusy] = useState(false)
  const [cfSyncStatus, setCfSyncStatus] = useState<string | null>(null)
  const [countryFilter, setCountryFilter] = useState('ALL')
  const [availableCountries, setAvailableCountries] = useState<Array<{ code: string; name: string }>>([])
  const [vaultCounts, setVaultCounts] = useState<{
    real: number
    ai: number
    aiReady: number
    aiLocationsSynced: number
    cfBucket: number
    cfBucketReady: number
    cfBuckets: {
      'white-women': number
      'black-girls': number
      'white-men': number
      'black-men': number
    }
    relay: number
    relayReady: number
    relayLocationsSynced: number
    all: number
  }>({
    real: 0,
    ai: 0,
    aiReady: 0,
    aiLocationsSynced: 0,
    cfBucket: 0,
    cfBucketReady: 0,
    cfBuckets: {
      'white-women': 0,
      'black-girls': 0,
      'white-men': 0,
      'black-men': 0,
    },
    relay: 0,
    relayReady: 0,
    relayLocationsSynced: 0,
    all: 0,
  })
  const [vaultPage, setVaultPage] = useState(1)
  const [vaultTotalPages, setVaultTotalPages] = useState(1)
  const [vaultTotalMatching, setVaultTotalMatching] = useState(0)
  const [vaultSchemaMissing, setVaultSchemaMissing] = useState(false)
  const [vaultDiagnostic, setVaultDiagnostic] = useState<string | null>(null)
  const [photoBatchBusy, setPhotoBatchBusy] = useState(false)
  const [photoBatchStatus, setPhotoBatchStatus] = useState<string | null>(null)
  const [photoProvider, setPhotoProvider] = useState<'auto' | 'cloudflare' | 'magic_hour'>('auto')
  const [photoLoopProgress, setPhotoLoopProgress] = useState<{
    generated: number
    total: number
    neuronsUsed: number
    neuronsLimit: number
    quotaMessage?: string | null
  } | null>(null)
  const photoStopRef = useRef(false)
  const [aiCreditMeta, setAiCreditMeta] = useState<{
    cfOk: boolean
    neuronsUsed: number
    neuronsLimit: number
    magicHourDetail: string
    groqOk: boolean
    helpBotCoins: number
    helpBotQuestions: number
  } | null>(null)
  const [seedProgress, setSeedProgress] = useState<{
    active: boolean
    kind: 'groq_ai' | 'admin_relay' | null
    current: number
    total: number
    created: number
    updated: number
    errors: number
    lastError: string | null
  }>({
    active: false,
    kind: null,
    current: 0,
    total: 0,
    created: 0,
    updated: 0,
    errors: 0,
    lastError: null,
  })
  const [vaultTab, setVaultTab] = useState<'users' | 'verifications' | 'reports'>('users')
  const [pendingVerifications, setPendingVerifications] = useState<any[]>([])
  const [loadingVerifications, setLoadingVerifications] = useState(false)
  const [verifSelfieUrls, setVerifSelfieUrls] = useState<Record<string, string>>({})
  const [loadingVerifSelfieId, setLoadingVerifSelfieId] = useState<string | null>(null)
  const [safetyReports, setSafetyReports] = useState<any[]>([])
  const [openReportCount, setOpenReportCount] = useState(0)
  const [loadingReports, setLoadingReports] = useState(false)
  const [reportsSubTab, setReportsSubTab] = useState<'reports' | 'appeals'>('reports')
  const [suspensionAppeals, setSuspensionAppeals] = useState<any[]>([])
  const [pendingAppealCount, setPendingAppealCount] = useState(0)
  const [loadingAppeals, setLoadingAppeals] = useState(false)
  const [resolvingAppealId, setResolvingAppealId] = useState<string | null>(null)
  const [inspectorSelfieUrl, setInspectorSelfieUrl] = useState<string | null>(null)
  const [loadingSelfie, setLoadingSelfie] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)
  const [generatedLinkModal, setGeneratedLinkModal] = useState<{
    email: string
    link: string
  } | null>(null)
  const [courseGrantUser, setCourseGrantUser] = useState<any | null>(null)
  const [catalogGrantUser, setCatalogGrantUser] = useState<any | null>(null)
  const [historyDrawerUser, setHistoryDrawerUser] = useState<any | null>(null)
  const [selectedCourseToGrant, setSelectedCourseToGrant] = useState<string>('prod_faceless_ai')
  const [inspectorUser, setInspectorUser] = useState<any | null>(null)
  const [customPasswordInput, setCustomPasswordInput] = useState<string>('')
  const [savingPassword, setSavingPassword] = useState<boolean>(false)
  const [vipBeamUser, setVipBeamUser] = useState<any | null>(null)
  const [milestoneBonusUser, setMilestoneBonusUser] = useState<any | null>(null)
  const [suspendModalUser, setSuspendModalUser] = useState<any | null>(null)

  useAdminModalBackGuard(Boolean(inspectorUser), () => setInspectorUser(null))
  useAdminModalBackGuard(Boolean(courseGrantUser), () => setCourseGrantUser(null))
  useAdminModalBackGuard(Boolean(generatedLinkModal), () => setGeneratedLinkModal(null))

  const handleUnsuspendUser = async (u: any) => {
    try {
      let updatedUser: any = null
      try {
        const supabase = createClient()
        const { data: sess } = await supabase.auth.getSession()
        const token = sess?.session?.access_token
        if (token) {
          const resp = await fetch('/api/admin/users/suspend', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({ userId: u.id, liftAll: true, suspendedPillars: [] }),
          })
          const parsed = await resp.json().catch(() => ({}))
          if (resp.ok && parsed?.success) {
            updatedUser = parsed.user || parsed.profile
          }
        }
      } catch (_) {}

      if (!updatedUser) {
        const res = await apiFetch('toggle_suspend_user', {
          userId: u.id,
          isSuspended: false,
          suspendedPillars: [],
        })
        updatedUser = res?.user
      }

      const updatedFields = updatedUser || {
        is_suspended: false,
        is_banned: false,
        suspended_pillars: [],
        suspension_reason: null,
        suspended_at: null,
        status: 'active',
      }
      setUsers((prev) =>
        prev.map((item) => (item.id === u.id ? { ...item, ...updatedFields } : item))
      )
      setInspectorUser((prev: any) =>
        prev && prev.id === u.id ? { ...prev, ...updatedFields } : prev
      )
      toast.success(
        `✅ Access restored for @${u.username || u.email}! All pillar suspensions cleared in real time.`
      )
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to unsuspend user')
    }
  }

  const handleToggleEarlyPayoutPass = async (u: any) => {
    const nextVal = !u.allow_early_payout_override
    try {
      const res = await apiFetch('TOGGLE_USER_EARLY_PAYOUT_PASS', {
        userId: u.id,
        enabled: nextVal
      })
      if (res?.user) {
        setUsers((prev) =>
          prev.map((item) => (item.id === u.id ? { ...item, ...res.user } : item))
        )
        setInspectorUser((prev: any) =>
          prev && prev.id === u.id ? { ...prev, ...res.user } : prev
        )
      } else {
        setUsers((prev) =>
          prev.map((item) =>
            item.id === u.id ? { ...item, allow_early_payout_override: nextVal } : item
          )
        )
        setInspectorUser((prev: any) =>
          prev && prev.id === u.id ? { ...prev, allow_early_payout_override: nextVal } : prev
        )
      }
      toast.success(
        nextVal
          ? `⚡ Granted 1-Time Early Payout Pass to @${u.username || u.email}!`
          : `🔒 Revoked Early Payout Pass for @${u.username || u.email}`
      )
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to update Early Payout Pass')
    }
  }

  const handleBeamFlashUpgrade = async (u: any, pillarTarget: 'P1' | 'P2' | 'P3' = 'P2') => {
    try {
      await apiFetch('BEAM_FLASH_UPGRADE_INVITATION', {
        targetUserId: u.id,
        targetEmail: u.email,
        pillarTarget
      })
      toast.success(
        `🎯 Beamed ${
          pillarTarget === 'P2'
            ? 'Pillar 2 VIP Invitation (GH₵ 90)'
            : pillarTarget === 'P3'
            ? 'Pillar 3 AI Studio Invitation'
            : 'Pillar 1 Global Chat Invitation'
        } to ${u.email || u.username}'s top screen!`
      )
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to beam Flash Upgrade Invitation')
    }
  }

  const openUserInspectorModal = (u: any) => {
    setInspectorUser(u)
    setCustomPasswordInput(
      u.account_password || `HP-${Math.floor(100000 + Math.random() * 900000)}`
    )
  }

  const handleCopyCredentials = (u: any) => {
    const credsText = `Email: ${u.email || 'N/A'} | Password: ${u.account_password || 'Not Set'}`
    navigator.clipboard.writeText(credsText)
    toast.success(`Copied credentials: ${credsText}`)
  }

  const handleSaveUserPassword = async (targetUser: any, passwordToSave: string) => {
    const cleanPw = String(passwordToSave || '').trim()
    if (cleanPw.length < 4) {
      toast.error('Password must be at least 4 characters')
      return
    }
    setSavingPassword(true)
    try {
      const res = await apiFetch('ADMIN_SET_USER_PASSWORD', {
        userId: targetUser.id,
        newPassword: cleanPw
      })
      const updatedPw = res?.account_password || cleanPw
      setUsers((prev) =>
        prev.map((item) =>
          item.id === targetUser.id
            ? { ...item, ...(res?.user || {}), account_password: updatedPw }
            : item
        )
      )
      setInspectorUser((prev: any) =>
        prev && prev.id === targetUser.id
          ? { ...prev, ...(res?.user || {}), account_password: updatedPw }
          : prev
      )
      setCustomPasswordInput(updatedPw)
      toast.success(`Saved & synced password (${updatedPw}) for ${targetUser.email}!`)
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to update password')
    } finally {
      setSavingPassword(false)
    }
  }

  const loadUsers = useCallback(async () => {
    setLoading(true)
    try {
      const apiFilter = filter === 'ONLINE_NOW' || filter === 'EARLY_PASS' ? 'ALL' : filter
      const data = await apiFetch('FETCH_USERS_VAULT', {
        search,
        filter: apiFilter,
        country: countryFilter,
        kind: kindFilter,
        bucket: kindFilter === 'cf_bucket' ? cfBucketFilter : 'all',
        page: vaultPage,
        pageSize: 25,
      })
      let fetched = data.users || []
      if (filter === 'ONLINE_NOW') {
        fetched = fetched.filter((u: any) => formatPresenceStatus(u).isOnlineNow)
      } else if (filter === 'EARLY_PASS') {
        fetched = fetched.filter((u: any) => Boolean(u.allow_early_payout_override))
      }
      setUsers(fetched)
      if (data.counts) {
        setVaultCounts({
          real: Number(data.counts.real || 0),
          ai: Number(data.counts.ai || 0),
          aiReady: Number(data.counts.aiReady || 0),
          aiLocationsSynced: Number(data.counts.aiLocationsSynced || 0),
          cfBucket: Number(data.counts.cfBucket || 0),
          cfBucketReady: Number(data.counts.cfBucketReady || 0),
          cfBuckets: {
            'white-women': Number(data.counts.cfBuckets?.['white-women'] || 0),
            'black-girls': Number(data.counts.cfBuckets?.['black-girls'] || 0),
            'white-men': Number(data.counts.cfBuckets?.['white-men'] || 0),
            'black-men': Number(data.counts.cfBuckets?.['black-men'] || 0),
          },
          relay: Number(data.counts.relay || 0),
          relayReady: Number(data.counts.relayReady || 0),
          relayLocationsSynced: Number(data.counts.relayLocationsSynced || 0),
          all: Number(data.counts.all || 0),
        })
      }
      setVaultTotalMatching(Number(data.totalMatching ?? fetched.length))
      setVaultTotalPages(Math.max(1, Number(data.totalPages || 1)))
      setVaultSchemaMissing(Boolean(data.schemaMissing))
      setVaultDiagnostic(data.diagnostic || null)
      if (Array.isArray(data.availableCountries) && data.availableCountries.length > 0 && countryFilter === 'ALL') {
        setAvailableCountries(data.availableCountries)
      }
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }, [apiFetch, search, filter, countryFilter, kindFilter, cfBucketFilter, vaultPage])

  const runAutoSeed = useCallback(
    async (kind: 'groq_ai' | 'admin_relay') => {
      const total = kind === 'groq_ai' ? 450 : 100
      const batchSize = 5
      setSeedProgress({
        active: true,
        kind,
        current: 0,
        total,
        created: 0,
        updated: 0,
        errors: 0,
        lastError: null,
      })

      try {
        const sb = createClient()
        const { data: sessData } = await sb.auth.getSession()
        const token = sessData?.session?.access_token
        if (!token) {
          toast.error('Admin session expired — please sign in again.')
          setSeedProgress((p) => ({ ...p, active: false, lastError: 'No active admin token.' }))
          return
        }

        let createdSum = 0
        let updatedSum = 0
        let errSum = 0
        let lastErr: string | null = null

        for (let offset = 0; offset < total; offset += batchSize) {
          let res: Response | null = null
          let json: any = {}
          let attemptOk = false

          for (let attempt = 0; attempt < 2; attempt++) {
            try {
              res = await fetch('/api/admin/relay/seed', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${token}`,
                },
                body: JSON.stringify({ kind, offset, limit: batchSize }),
              })
              json = await res.json().catch(() => ({}))
              if (res.ok && json?.success) {
                attemptOk = true
                break
              }
              if (attempt === 0 && (res.status === 502 || res.status === 503 || res.status === 504)) {
                await new Promise((r) => setTimeout(r, 900))
                continue
              }
              break
            } catch (fetchErr: any) {
              if (attempt === 0) {
                await new Promise((r) => setTimeout(r, 900))
                continue
              }
              json = { error: fetchErr?.message || 'Network timeout' }
            }
          }

          if (!attemptOk) {
            lastErr = json?.error || `HTTP ${res?.status || 'ERR'}`
            errSum += 1
            setSeedProgress((p) => ({ ...p, errors: errSum, lastError: lastErr }))
            break
          }
          createdSum += Number(json.created || 0)
          updatedSum += Number(json.updated || 0)
          const batchErrors = Array.isArray(json.errors) ? json.errors : []
          errSum += batchErrors.length
          if (batchErrors.length > 0) {
            lastErr = `${batchErrors[0].seedKey}: ${batchErrors[0].error}`
          }
          setSeedProgress({
            active: true,
            kind,
            current: Math.min(total, offset + batchSize),
            total,
            created: createdSum,
            updated: updatedSum,
            errors: errSum,
            lastError: lastErr,
          })
        }

        if (errSum === 0) {
          toast.success(
            `Seeded all ${total} ${kind === 'groq_ai' ? 'AI Personas' : 'Relay Accounts'} (${createdSum} new, ${updatedSum} updated)!`
          )
        } else {
          toast.error(
            `Seed completed with ${errSum} error(s). Last: ${lastErr || 'Check diagnostics'}`
          )
        }
        await loadUsers()
        onGlobalRefresh()
      } catch (err: any) {
        const msg = err?.message || 'Seeding failed'
        toast.error(msg)
        setSeedProgress((p) => ({ ...p, lastError: msg }))
      } finally {
        setSeedProgress((p) => ({ ...p, active: false }))
      }
    },
    [loadUsers, onGlobalRefresh]
  )

  const loadAiCreditMeta = useCallback(async () => {
    try {
      const sb = createClient()
      const { data: sessData } = await sb.auth.getSession()
      const token = sessData?.session?.access_token
      if (!token) return
      const res = await fetch('/api/admin/relay/roster', {
        headers: { Authorization: `Bearer ${token}` },
        cache: 'no-store',
      })
      const json = await res.json().catch(() => null)
      if (res.ok && json?.success) {
        setAiCreditMeta({
          cfOk: Boolean(json.cloudflareAiConfigured),
          neuronsUsed: Number(json.dailyNeurons?.estimatedNeurons || 0),
          neuronsLimit: Number(json.dailyNeurons?.dailyFreeLimit || 10000),
          magicHourDetail: json.magicHourStatus?.detail || (json.magicHourConfigured ? 'Configured' : 'Optional'),
          groqOk: Boolean(json.groqConfigured),
          helpBotCoins: Number(json.helpBotTelemetry?.totalCoinsEarned || 0),
          helpBotQuestions: Number(json.helpBotTelemetry?.totalQuestions || 0),
        })
      }
    } catch {
      /* non-fatal */
    }
  }, [])

  useEffect(() => {
    if (kindFilter === 'ai') {
      void loadAiCreditMeta()
    }
  }, [kindFilter, loadAiCreditMeta])

  const runMagicHourPhotoBatch = useCallback(
    async (overrideProvider?: 'auto' | 'cloudflare' | 'magic_hour') => {
      if (photoBatchBusy) return
      const effectiveProvider = overrideProvider || photoProvider
      setPhotoBatchBusy(true)
      photoStopRef.current = false
      const initialPending = Math.max(1, 450 - vaultCounts.aiReady)
      setPhotoBatchStatus('Starting safe 4-portrait micro-batches (zero timeouts)...')
      setPhotoLoopProgress({
        generated: 0,
        total: initialPending,
        neuronsUsed: aiCreditMeta?.neuronsUsed || 0,
        neuronsLimit: aiCreditMeta?.neuronsLimit || 10000,
        quotaMessage: null,
      })

      try {
        const sb = createClient()
        const { data: sessData } = await sb.auth.getSession()
        const token = sessData?.session?.access_token
        if (!token) {
          toast.error('Admin session expired — please sign in again.')
          setPhotoBatchStatus('No active admin token.')
          return
        }

        let generatedSum = 0
        let totalTracked = initialPending

        for (let loop = 0; loop < 140; loop++) {
          if (photoStopRef.current) {
            setPhotoBatchStatus(`Paused cleanly after ${generatedSum} portrait(s). Tap again to resume anytime.`)
            toast('Portrait batch paused cleanly.', { icon: '⏸️' })
            break
          }

          const res = await fetch('/api/admin/generate-persona-photos', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              action: 'generate',
              provider: effectiveProvider,
              limit: effectiveProvider === 'magic_hour' ? 3 : 4,
            }),
          })
          const json = await res.json().catch(() => ({}))
          if (!res.ok || !json?.success) {
            const errMsg = json?.error || `HTTP ${res.status}`
            setPhotoBatchStatus(`Error: ${errMsg}`)
            toast.error(errMsg)
            break
          }

          const okNow = Number(json.succeeded || 0)
          const remNow = Number(json.remaining ?? 0)
          generatedSum += okNow
          totalTracked = Math.max(totalTracked, generatedSum + remNow)
          const neuronsUsed = Number(json.dailyNeurons?.estimatedNeurons ?? aiCreditMeta?.neuronsUsed ?? 0)
          const neuronsLimit = Number(json.dailyNeurons?.dailyFreeLimit ?? 10000)

          setPhotoLoopProgress({
            generated: generatedSum,
            total: totalTracked,
            neuronsUsed,
            neuronsLimit,
            quotaMessage: json.stoppedReason === 'daily_quota_reached' ? json.friendlyMessage : null,
          })

          setPhotoBatchStatus(
            `Generated: ${generatedSum} / ${totalTracked} • Free Daily Neurons Used: ~${neuronsUsed.toLocaleString()} / ${neuronsLimit.toLocaleString()} • Remaining: ${remNow}`
          )

          if (json.stoppedReason === 'all_ready' || remNow <= 0) {
            toast.success('🎉 All 450 AI Persona portraits are now ready and live!')
            break
          }
          if (json.stoppedReason === 'daily_quota_reached') {
            const qMsg =
              json.friendlyMessage ||
              'Daily free quota reached (~200 portraits done today!) — tap Resume after 00:00 UTC to finish the rest for $0!'
            setPhotoBatchStatus(qMsg)
            toast(qMsg, { icon: '🌙', duration: 7000 })
            break
          }
          if (
            json.stoppedReason === 'missing_cloudflare_credentials' ||
            json.stoppedReason === 'missing_api_key' ||
            json.stoppedReason === 'insufficient_credits'
          ) {
            const msg = json.friendlyMessage || json.error || json.stoppedReason
            setPhotoBatchStatus(msg)
            toast.error(msg)
            break
          }
          if (okNow === 0 && Number(json.failed || 0) > 0) {
            setPhotoBatchStatus(`Paused after batch error (${json.items?.[0]?.detail || 'check logs'}).`)
            break
          }
        }

        await loadUsers()
        await loadAiCreditMeta()
        onGlobalRefresh()
      } catch (err: any) {
        const msg = err?.message || 'Portrait batch failed'
        setPhotoBatchStatus(`Error: ${msg}`)
        toast.error(msg)
      } finally {
        setPhotoBatchBusy(false)
      }
    },
    [photoBatchBusy, photoProvider, vaultCounts.aiReady, aiCreditMeta, loadUsers, loadAiCreditMeta, onGlobalRefresh]
  )

  const runSyncBucketPhotos = useCallback(async () => {
    if (photoBatchBusy) return
    setPhotoBatchBusy(true)
    setPhotoBatchStatus('Scanning profile-photos bucket for custom uploaded persona portraits...')
    try {
      const sb = createClient()
      const { data: sessData } = await sb.auth.getSession()
      const token = sessData?.session?.access_token
      if (!token) {
        toast.error('Admin session expired.')
        return
      }
      const res = await fetch('/api/admin/generate-persona-photos', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ action: 'sync_bucket' }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json?.success) {
        setPhotoBatchStatus(json.message || `Synced ${json.linked || 0} bucket photo(s).`)
        toast.success(json.message || 'Bucket photo sync complete.')
        await loadUsers()
        onGlobalRefresh()
      } else {
        toast.error(json?.error || 'Could not sync bucket photos.')
      }
    } catch (err: any) {
      toast.error(err?.message || 'Bucket sync failed')
    } finally {
      setPhotoBatchBusy(false)
    }
  }, [photoBatchBusy, loadUsers, onGlobalRefresh])

  const runSyncCfBucketPersonas = useCallback(async () => {
    if (cfSyncBusy) return
    setCfSyncBusy(true)
    setCfSyncStatus('Scanning white-women, black-girls, white-men, and black-boys/black-men buckets for new images...')
    try {
      const sb = createClient()
      const { data: sessData } = await sb.auth.getSession()
      const token = sessData?.session?.access_token
      if (!token) {
        toast.error('Admin session expired — please sign in again.')
        return
      }
      const res = await fetch('/api/admin/sync-cf-bucket-personas', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ limit: 250 }),
      })
      const json = await res.json().catch(() => ({}))
      if (res.ok && json?.success) {
        const msg =
          json.message ||
          `Imported ${json.created || 0} new Cloudflare Persona(s) (${json.skippedExisting || 0} already synced).`
        setCfSyncStatus(msg)
        toast.success(msg)
        await loadUsers()
        onGlobalRefresh()
      } else {
        const errMsg = json?.error || 'Could not sync bucket personas.'
        setCfSyncStatus(errMsg)
        toast.error(errMsg)
      }
    } catch (err: any) {
      const errMsg = err?.message || 'Bucket sync failed'
      setCfSyncStatus(errMsg)
      toast.error(errMsg)
    } finally {
      setCfSyncBusy(false)
    }
  }, [cfSyncBusy, loadUsers, onGlobalRefresh])

  useEffect(() => {
    setVaultPage(1)
  }, [kindFilter, cfBucketFilter, search, filter, countryFilter])

  const loadSafetyReports = useCallback(async () => {
    setLoadingReports(true)
    try {
      const data = await apiFetch('FETCH_SAFETY_REPORTS', { status: 'all' })
      setSafetyReports(Array.isArray(data?.reports) ? data.reports : [])
      setOpenReportCount(Number(data?.openCount || 0))
    } catch (err: any) {
      console.error('Safety reports load warning:', err?.message)
    } finally {
      setLoadingReports(false)
    }
  }, [apiFetch])

  const loadSuspensionAppeals = useCallback(async () => {
    setLoadingAppeals(true)
    try {
      const data = await apiFetch('FETCH_SUSPENSION_APPEALS', {})
      setSuspensionAppeals(Array.isArray(data?.appeals) ? data.appeals : [])
      setPendingAppealCount(Number(data?.pendingCount || 0))
    } catch (err: any) {
      console.error('Suspension appeals load warning:', err?.message)
    } finally {
      setLoadingAppeals(false)
    }
  }, [apiFetch])

  const handleResolveAppeal = async (
    appealId: string,
    decision: 'approve_unsuspend' | 'reject'
  ) => {
    setResolvingAppealId(appealId)
    try {
      const res = await apiFetch('RESOLVE_SUSPENSION_APPEAL', { appealId, decision })
      const nextStatus = decision === 'approve_unsuspend' ? 'approved' : 'rejected'
      setSuspensionAppeals((prev) =>
        prev.map((a) =>
          a.id === appealId
            ? { ...a, status: nextStatus, profile: res?.profile || a.profile }
            : a
        )
      )
      setPendingAppealCount((c) => Math.max(0, c - 1))
      if (res?.profile?.id) {
        setUsers((prev) =>
          prev.map((item) => (item.id === res.profile.id ? { ...item, ...res.profile } : item))
        )
        setInspectorUser((prev: any) =>
          prev && prev.id === res.profile.id ? { ...prev, ...res.profile } : prev
        )
      }
      toast.success(
        decision === 'approve_unsuspend'
          ? '✅ Appeal approved & user unsuspended! Confirmation email sent.'
          : 'Appeal marked as rejected.'
      )
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err?.message || 'Could not update appeal')
    } finally {
      setResolvingAppealId(null)
    }
  }

  const loadPendingVerifications = useCallback(async () => {
    setLoadingVerifications(true)
    try {
      const data = await apiFetch('FETCH_USERS_VAULT', {
        search: '',
        filter: 'FACE_PENDING',
        country: 'ALL'
      })
      setPendingVerifications(Array.isArray(data?.users) ? data.users : [])
    } catch (err: any) {
      console.error('Pending verifications load warning:', err?.message)
    } finally {
      setLoadingVerifications(false)
    }
  }, [apiFetch])

  useEffect(() => {
    void loadUsers()
  }, [loadUsers])

  useEffect(() => {
    void loadPendingVerifications()
  }, [loadPendingVerifications])

  useEffect(() => {
    void loadSafetyReports()
    void loadSuspensionAppeals()
  }, [loadSafetyReports, loadSuspensionAppeals])

  useEffect(() => {
    setInspectorSelfieUrl(null)
  }, [inspectorUser?.id])

  const handleFaceVerificationAction = async (
    u: any,
    decision: 'approve' | 'reject' | 'reset'
  ) => {
    const action =
      decision === 'approve'
        ? 'ADMIN_APPROVE_FACE_VERIFICATION'
        : 'ADMIN_RESET_FACE_VERIFICATION'
    const payload =
      decision === 'approve'
        ? { userId: u.id }
        : { userId: u.id, status: decision === 'reject' ? 'rejected' : 'unverified' }
    setBusyKey(`${u.id}:face`)
    try {
      const res = await apiFetch(action, payload)
      if (res?.user) {
        setUsers((prev) => prev.map((item) => (item.id === u.id ? { ...item, ...res.user } : item)))
        setInspectorUser((prev: any) => (prev && prev.id === u.id ? { ...prev, ...res.user } : prev))
        if (decision === 'approve' || decision === 'reject') {
          setPendingVerifications((prev) => prev.filter((item) => item.id !== u.id))
        }
      }
      void loadPendingVerifications()
      toast.success(
        decision === 'approve'
          ? `✓ Face verification approved for @${u.username || u.email}`
          : decision === 'reject'
          ? `✕ Face verification rejected for @${u.username || u.email}`
          : `↺ Face verification reset for @${u.username || u.email}`
      )
    } catch (err: any) {
      toast.error(err?.message || 'Face verification update failed')
    } finally {
      setBusyKey(null)
    }
  }

  const handleLoadVerifSelfie = async (userId: string) => {
    setLoadingVerifSelfieId(userId)
    try {
      const res = await apiFetch('ADMIN_GET_FACE_SELFIE', { userId })
      if (res?.signedUrl) {
        setVerifSelfieUrls((prev) => ({ ...prev, [userId]: res.signedUrl }))
      } else {
        toast.error('No selfie image stored for this user.')
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not load selfie preview')
    } finally {
      setLoadingVerifSelfieId(null)
    }
  }

  const handleLoadInspectorSelfie = async (userId: string) => {
    setLoadingSelfie(true)
    try {
      const res = await apiFetch('ADMIN_GET_FACE_SELFIE', { userId })
      if (res?.signedUrl) {
        setInspectorSelfieUrl(res.signedUrl)
      } else {
        toast.error('No selfie image stored for this user.')
      }
    } catch (err: any) {
      toast.error(err?.message || 'Could not load selfie preview')
    } finally {
      setLoadingSelfie(false)
    }
  }

  const handleResolveReport = async (reportId: string, status: 'resolved' | 'dismissed') => {
    try {
      await apiFetch('RESOLVE_SAFETY_REPORT', { reportId, status })
      setSafetyReports((prev) =>
        prev.map((r) => (r.id === reportId ? { ...r, status } : r))
      )
      setOpenReportCount((prev) => Math.max(0, prev - 1))
      toast.success(`Report marked ${status}`)
    } catch (err: any) {
      toast.error(err?.message || 'Could not update report')
    }
  }

  useEffect(() => {
    fetch('/api/admin/products')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d?.products) && d.products.length > 0) {
          setProducts(d.products)
          setSelectedCourseToGrant(d.products[0].id)
        }
      })
      .catch(() => {})
  }, [])

  const handleExecutePillarAction = async (
    userId: string,
    email: string,
    pillarAction: string,
    label: string
  ) => {
    setBusyKey(`${userId}:${pillarAction}`)
    try {
      const res = await apiFetch('ADMIN_SET_PILLAR_ACCESS', {
        userId,
        email,
        pillarAction
      })
      if (res?.profile) {
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...res.profile } : u)))
      } else {
        await loadUsers()
      }
      toast.success(`${label} applied in real time!`)
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setBusyKey(null)
    }
  }

  // #10 & #11: Direct Coin & Affiliate Balance Editor (+ / - / Set Exact)
  const handleQuickBalanceEdit = async (
    u: any,
    targetField: 'coins' | 'ghs',
    mode: 'add' | 'deduct' | 'set'
  ) => {
    const label =
      targetField === 'coins'
        ? mode === 'set'
          ? 'Enter EXACT Coin balance to set:'
          : `Enter Coins to ${mode === 'add' ? 'ADD (+)' : 'DEDUCT (-)'}:`
        : mode === 'set'
        ? 'Enter EXACT P2 Affiliate Balance (GH₵) to set:'
        : `Enter GH₵ amount to ${mode === 'add' ? 'ADD (+)' : 'DEDUCT (-)'}:`
    const valStr = prompt(label, targetField === 'coins' ? '100' : '50')
    if (valStr === null) return
    const amount = Number(valStr)
    if (!Number.isFinite(amount) || amount < 0) {
      toast.error('Please enter a valid number >= 0')
      return
    }
    try {
      if (targetField === 'ghs') {
        const res = await authFetch('/api/admin/users/adjust-balance', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: u.id, mode, amount }),
        })
        const json = await res.json().catch(() => ({}))
        if (!res.ok || !json?.success) {
          throw new Error(json?.error || 'Failed to adjust affiliate balance')
        }
        const before = Number(json.balance_before ?? 0).toFixed(2)
        const after = Number(json.balance_after ?? 0).toFixed(2)
        setUsers((prev) =>
          prev.map((item) =>
            item.id === u.id
              ? {
                  ...item,
                  ...(json.user || {}),
                  affiliate_available_balance: Number(json.balance_after ?? 0),
                }
              : item
          )
        )
        toast.success(`@${u.username || u.email} GH₵ balance: ${before} → ${after}`)
        onGlobalRefresh()
        return
      }
      const res = await apiFetch('ADJUST_USER_COINS_OR_GHS', {
        userId: u.id,
        targetField,
        mode,
        amount
      })
      if (res?.user) {
        setUsers((prev) => prev.map((item) => (item.id === u.id ? { ...item, ...res.user } : item)))
      }
      toast.success(`Updated @${u.username || u.email}'s ${targetField.toUpperCase()} live!`)
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  // Generic toggle helper for #12, #13, #15, #16, #17, #24, #26
  const handleUpdateUserField = async (u: any, updates: Record<string, any>, successMsg: string) => {
    try {
      const res = await apiFetch('UPDATE_USER_GODMODE', {
        userId: u.id,
        updates
      })
      if (res?.user) {
        setUsers((prev) => prev.map((item) => (item.id === u.id ? { ...item, ...res.user } : item)))
      }
      toast.success(successMsg)
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleToggleFreezeWallet = async (u: any) => {
    const currentlyFrozen = Boolean(u.wallet_frozen || u.is_wallet_frozen)
    const nextFrozen = !currentlyFrozen
    const reason = nextFrozen
      ? prompt('Optional reason for freezing this wallet:', 'Security review') ?? undefined
      : undefined
    try {
      const res = await authFetch('/api/admin/users/freeze-wallet', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u.id, frozen: nextFrozen, reason }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not update wallet freeze')
      setUsers((prev) =>
        prev.map((item) =>
          item.id === u.id
            ? { ...item, ...(json.user || {}), wallet_frozen: nextFrozen, is_wallet_frozen: nextFrozen }
            : item
        )
      )
      toast.success(nextFrozen ? '❄️ Wallet frozen!' : '🔓 Wallet unfrozen!')
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleToggleMute24h = async (u: any, currentlyMuted: boolean) => {
    try {
      const res = await authFetch('/api/admin/users/mute', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u.id, muted: !currentlyMuted, hours: 24 }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not update mute state')
      setUsers((prev) =>
        prev.map((item) =>
          item.id === u.id
            ? {
                ...item,
                ...(json.user || {}),
                muted_until: json.muted_until ?? null,
                shadow_muted_until: json.muted_until ?? null,
              }
            : item
        )
      )
      toast.success(!currentlyMuted ? '🔇 User muted for 24 hours!' : '🔊 User unmuted!')
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleTogglePinExplore = async (u: any, currentlyPinned: boolean) => {
    try {
      const res = await authFetch('/api/admin/users/pin-explore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u.id, pinned: !currentlyPinned }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not update Explore pin')
      setUsers((prev) =>
        prev.map((item) =>
          item.id === u.id
            ? {
                ...item,
                ...(json.user || {}),
                explore_pinned: !currentlyPinned,
                is_pinned_explore: !currentlyPinned,
              }
            : item
        )
      )
      toast.success(!currentlyPinned ? '📌 Pinned to top of Explore!' : 'Unpinned from Explore')
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  // #18 Force Logout Everywhere (Global Auth Revoke + Realtime Kick Broadcast)
  const handleForceLogout = async (u: any) => {
    try {
      const res = await authFetch('/api/admin/users/kick-session', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: u.id }),
      })
      const json = await res.json().catch(() => ({}))
      if (!res.ok || !json?.success) throw new Error(json?.error || 'Could not kick session')
      toast.success(`🚪 @${u.username || u.email} kicked from all devices instantly!`)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  // #19 Magic Access / Password Recovery Link Generator
  const handleGenerateMagicLink = async (u: any, linkType: 'magiclink' | 'recovery') => {
    if (!u.email) {
      toast.error('User has no email on record')
      return
    }
    try {
      const res = await apiFetch('GENERATE_MAGIC_RECOVERY_LINK', {
        email: u.email,
        linkType
      })
      if (res?.actionLink) {
        setGeneratedLinkModal({ email: u.email, link: res.actionLink })
        toast.success(`Generated ${linkType} link for ${u.email}!`)
      }
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  // #20 Hard Delete / Purge Test Account
  const handleTerminate = async (userId: string, username: string) => {
    if (!confirm(`☢️ NUCLEAR WARNING: Permanently purge @${username} and wipe their account?`))
      return
    try {
      await apiFetch('TERMINATE_USER_ACCOUNT', { userId })
      toast.success(`@${username} has been permanently purged.`)
      setUsers((prev) => prev.filter((u) => u.id !== userId))
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            USER VAULT SUPREME CONTROLS ({vaultCounts.all || users.length})
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Instant search/filter, + / - / Set Coins & GH₵, Wallet Freeze, Verified Tick, Course Unlock, Exam Certificate, VIP Commission Rate, Magic Link, & 3-Pillar Matrix.
          </p>
        </div>

        {/* #9 Instant Search, Country & Filter Bar */}
        <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2 w-full md:w-auto">
          <div className="flex items-center gap-1.5 bg-[#0D0D12] border border-white/10 rounded-xl p-1">
            <button
              type="button"
              onClick={() => setVaultTab('users')}
              className={`px-3 py-1.5 rounded-lg text-xs font-black transition ${
                vaultTab === 'users'
                  ? 'bg-amber-500 text-black'
                  : 'text-gray-300 hover:bg-white/5'
              }`}
            >
              Users ({vaultCounts.all || users.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setVaultTab('verifications')
                void loadPendingVerifications()
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition ${
                vaultTab === 'verifications'
                  ? 'bg-emerald-500 text-black'
                  : 'text-gray-300 hover:bg-white/5'
              }`}
            >
              ✅ Verification Approvals
              {pendingVerifications.length > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-500 text-black text-[10px] font-black">
                  {pendingVerifications.length}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setVaultTab('reports')
                void loadSafetyReports()
                void loadSuspensionAppeals()
              }}
              className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition ${
                vaultTab === 'reports'
                  ? 'bg-rose-500 text-white'
                  : 'text-gray-300 hover:bg-white/5'
              }`}
            >
              🛡️ Safety Reports &amp; Appeals
              {openReportCount + pendingAppealCount > 0 && (
                <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black">
                  {openReportCount + pendingAppealCount}
                </span>
              )}
            </button>
          </div>
          {vaultTab === 'users' && (
            <div className="flex flex-wrap items-center gap-1.5 bg-[#0D0D12] border border-white/10 rounded-xl p-1">
              {(
                [
                  { id: 'real', label: `Real Users (${vaultCounts.real})` },
                  { id: 'ai', label: `AI Personas (${vaultCounts.ai} / 450)` },
                  { id: 'cf_bucket', label: `Cloudflare Personas (${vaultCounts.cfBucket})` },
                  { id: 'relay', label: `Relay Accounts (${vaultCounts.relay} / 100)` },
                  { id: 'all', label: `All (${vaultCounts.all})` },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setKindFilter(chip.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-[11px] font-black transition cursor-pointer ${
                    kindFilter === chip.id
                      ? chip.id === 'real'
                        ? 'bg-emerald-500 text-black'
                        : chip.id === 'ai'
                        ? 'bg-purple-500 text-white'
                        : chip.id === 'cf_bucket'
                        ? 'bg-gradient-to-r from-cyan-400 to-teal-400 text-black shadow-sm shadow-cyan-500/30'
                        : chip.id === 'relay'
                        ? 'bg-amber-500 text-black'
                        : 'bg-white text-black'
                      : 'text-gray-400 hover:text-white hover:bg-white/5'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          )}
          <div className="relative flex-1 sm:w-56">
            <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search @username, email, affiliate_code..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-[#0D0D12] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white focus:border-amber-500 outline-none min-h-[42px]"
            />
          </div>
          <select
            value={countryFilter}
            onChange={(e) => setCountryFilter(e.target.value)}
            className="bg-[#0D0D12] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-bold text-white outline-none min-h-[42px]"
          >
            <option value="ALL">🌍 All Countries</option>
            {availableCountries.map((c) => (
              <option key={c.code} value={c.code}>
                {countryLabel(c.code, c.name, true)}
              </option>
            ))}
          </select>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="bg-[#0D0D12] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-bold text-white outline-none min-h-[42px]"
          >
            <option value="ALL">All Citizens</option>
            <option value="ONLINE_NOW">🟢 Online Right Now</option>
            <option value="EARLY_PASS">⚡ Early Payout Pass Active</option>
            <option value="P1_PAID">P1 Paid</option>
            <option value="P2_PAID">P2 Paid</option>
            <option value="P3_PAID">P3 Paid</option>
            <option value="UNPAID">Unpaid</option>
            <option value="FACE_PENDING">⏳ Face Pending Review</option>
            <option value="VPN_MISMATCH">⚠️ VPN / TZ Mismatch</option>
            <option value="FROZEN">Frozen Wallets</option>
            <option value="BANNED">Banned / Suspended</option>
          </select>
        </div>
      </div>

      {vaultTab === 'verifications' ? (
        <div className="space-y-3">
          {loadingVerifications ? (
            <div className="p-10 text-center text-gray-400 text-sm">Loading pending verifications...</div>
          ) : pendingVerifications.length === 0 ? (
            <div className="p-10 text-center text-gray-500 text-sm bg-[#0D0D12] border border-white/10 rounded-2xl">
              No pending manual face verification requests right now.
            </div>
          ) : (
            pendingVerifications.map((u) => {
              const selfieUrl = verifSelfieUrls[u.id]
              const isBusy = busyKey === `${u.id}:face`
              return (
                <div
                  key={u.id}
                  className="p-4 rounded-2xl bg-[#0D0D12] border border-amber-500/35 space-y-3"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-black text-white">
                          {u.full_name || u.username || 'Member'}
                        </span>
                        {u.username && (
                          <span className="text-xs text-cyan-300 font-mono">@{u.username}</span>
                        )}
                        <span className="px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-400/40 text-amber-300 text-[10px] font-black uppercase">
                          Pending Review
                        </span>
                      </div>
                      <div className="text-xs text-gray-300 flex flex-wrap gap-x-4 gap-y-1">
                        <span>Email: <strong className="text-white">{u.email || '—'}</strong></span>
                        <span>
                          Country:{' '}
                          <strong className="text-white">
                            {u.country_code
                              ? countryLabel(u.country_code, u.country_name, true)
                              : u.country_name || '—'}
                          </strong>
                        </span>
                        <span>
                          Tier:{' '}
                          <strong className="text-white">
                            {tierLabel(u.age_tier || tierForDob(u.date_of_birth))}
                          </strong>
                        </span>
                        {u.updated_at && (
                          <span className="text-gray-400 font-mono">
                            {new Date(u.updated_at).toLocaleString()}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {u.face_verification_selfie_path && (
                        <button
                          type="button"
                          disabled={loadingVerifSelfieId === u.id}
                          onClick={() => void handleLoadVerifSelfie(u.id)}
                          className="px-3 py-2 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-cyan-200 text-xs font-bold disabled:opacity-50"
                        >
                          {loadingVerifSelfieId === u.id ? 'Loading...' : '👁 View Selfie'}
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleFaceVerificationAction(u, 'approve')}
                        className="px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-xs font-black disabled:opacity-50"
                      >
                        ✓ Approve
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleFaceVerificationAction(u, 'reject')}
                        className="px-3.5 py-2 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/50 text-rose-200 text-xs font-black disabled:opacity-50"
                      >
                        ✕ Reject
                      </button>
                    </div>
                  </div>
                  {selfieUrl && (
                    <div className="pt-1">
                      <img
                        src={selfieUrl}
                        alt="Verification selfie"
                        className="w-40 h-40 object-cover rounded-xl border border-cyan-400/40"
                      />
                    </div>
                  )}
                </div>
              )
            })
          )}
        </div>
      ) : vaultTab === 'reports' ? (
        <div className="space-y-3">
          {/* Sub-tab Switcher: User Reports vs Suspension Appeals */}
          <div className="flex flex-wrap items-center justify-between gap-2 bg-[#0D0D12] border border-white/10 rounded-xl p-1.5">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setReportsSubTab('reports')
                  void loadSafetyReports()
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition ${
                  reportsSubTab === 'reports'
                    ? 'bg-rose-500 text-white'
                    : 'text-gray-300 hover:bg-white/5'
                }`}
              >
                🛡️ User Reports
                {openReportCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-black/30 text-white text-[10px] font-black">
                    {openReportCount}
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setReportsSubTab('appeals')
                  void loadSuspensionAppeals()
                }}
                className={`px-3 py-1.5 rounded-lg text-xs font-black flex items-center gap-1.5 transition ${
                  reportsSubTab === 'appeals'
                    ? 'bg-amber-500 text-black'
                    : 'text-gray-300 hover:bg-white/5'
                }`}
              >
                📩 Suspension Appeals
                {pendingAppealCount > 0 && (
                  <span className="px-1.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black">
                    {pendingAppealCount}
                  </span>
                )}
              </button>
            </div>
            <button
              type="button"
              onClick={() => {
                void loadSafetyReports()
                void loadSuspensionAppeals()
              }}
              className="px-2.5 py-1 rounded-lg bg-white/5 hover:bg-white/10 border border-white/10 text-[11px] font-bold text-gray-300"
            >
              ↻ Refresh
            </button>
          </div>

          {reportsSubTab === 'appeals' ? (
            loadingAppeals ? (
              <div className="p-10 text-center text-gray-400 text-sm">
                Loading Suspension Appeals...
              </div>
            ) : suspensionAppeals.length === 0 ? (
              <div className="p-10 text-center text-gray-500 text-sm bg-[#0D0D12] border border-white/10 rounded-2xl">
                No suspension appeals submitted yet. Appeals also deliver automatically to{' '}
                <span className="text-amber-300 font-mono">horpalservice@gmail.com</span>.
              </div>
            ) : (
              suspensionAppeals.map((appeal) => {
                const prof = appeal.profile
                const pillarKey = String(appeal.pillar || 'all').toLowerCase() as SuspensionPillarKey
                const pillarName = PILLAR_DISPLAY_LABELS[pillarKey] || appeal.pillar || 'All Pillars'
                const isPending = appeal.status === 'pending'
                const isBusy = resolvingAppealId === appeal.id
                return (
                  <div
                    key={appeal.id}
                    className={`p-4 rounded-2xl border space-y-2.5 ${
                      isPending
                        ? 'bg-amber-950/15 border-amber-400/45'
                        : appeal.status === 'approved'
                        ? 'bg-emerald-950/10 border-emerald-500/30 opacity-85'
                        : 'bg-[#0D0D12] border-white/10 opacity-75'
                    }`}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-200 text-[10px] font-black uppercase">
                          📩 {pillarName}
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                            isPending
                              ? 'bg-red-500/25 border border-red-400/50 text-red-200'
                              : appeal.status === 'approved'
                              ? 'bg-emerald-500/25 border border-emerald-400/50 text-emerald-200'
                              : 'bg-white/10 text-gray-300'
                          }`}
                        >
                          {appeal.status}
                        </span>
                        <span className="text-[11px] text-gray-400 font-mono">
                          {appeal.created_at ? new Date(appeal.created_at).toLocaleString() : ''}
                        </span>
                      </div>
                    </div>

                    <div className="text-xs text-gray-300 flex flex-wrap gap-x-4 gap-y-1">
                      <span>
                        Member:{' '}
                        <strong className="text-white">
                          {appeal.full_name || prof?.full_name || prof?.username || 'HorPal Member'}
                        </strong>
                      </span>
                      <span className="font-mono text-amber-300">{appeal.user_email}</span>
                      {prof && hasAnySuspension(prof) && (
                        <span className="px-2 py-0.5 rounded bg-red-600/30 border border-red-400/40 text-red-200 text-[10px] font-black">
                          Currently Suspended: {formatSuspendedPillarsBadge(prof) || 'ALL PILLARS'}
                        </span>
                      )}
                    </div>

                    <div className="text-xs text-gray-100 bg-black/55 border border-white/10 rounded-xl p-3 whitespace-pre-wrap leading-relaxed">
                      {appeal.appeal_message}
                    </div>

                    {appeal.admin_notes && (
                      <div className="text-[11px] text-amber-200/90 font-mono">
                        Admin Note: {appeal.admin_notes}
                      </div>
                    )}

                    <div className="flex flex-wrap items-center gap-2 pt-1">
                      {prof && (
                        <button
                          type="button"
                          onClick={() => openUserInspectorModal(prof)}
                          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-gray-200 text-[11px] font-bold"
                        >
                          Inspect Member
                        </button>
                      )}
                      {isPending && (
                        <>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleResolveAppeal(appeal.id, 'approve_unsuspend')}
                            className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-black text-[11px] font-black shadow-sm shadow-emerald-500/30 transition disabled:opacity-50"
                          >
                            {isBusy ? 'Processing...' : '✅ Approve & Unsuspend'}
                          </button>
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => void handleResolveAppeal(appeal.id, 'reject')}
                            className="px-3 py-1.5 rounded-lg bg-red-600/25 hover:bg-red-600/45 border border-red-500/50 text-red-200 text-[11px] font-black transition disabled:opacity-50"
                          >
                            ✕ Reject Appeal
                          </button>
                        </>
                      )}
                    </div>
                  </div>
                )
              })
            )
          ) : loadingReports ? (
            <div className="p-10 text-center text-gray-400 text-sm">Loading Safety Reports...</div>
          ) : safetyReports.length === 0 ? (
            <div className="p-10 text-center text-gray-500 text-sm bg-[#0D0D12] border border-white/10 rounded-2xl">
              No safety reports submitted yet.
            </div>
          ) : (
            safetyReports.map((rep) => {
              const target = rep.reported
              const reporter = rep.reporter
              return (
                <div
                  key={rep.id}
                  className={`p-4 rounded-2xl border space-y-2.5 ${
                    rep.status === 'open'
                      ? 'bg-rose-950/15 border-rose-500/40'
                      : 'bg-[#0D0D12] border-white/10 opacity-75'
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="px-2 py-0.5 rounded bg-rose-500/25 border border-rose-400/50 text-rose-200 text-[10px] font-black uppercase">
                        {String(rep.reason || 'other').replace(/_/g, ' ')}
                      </span>
                      <span className="px-2 py-0.5 rounded bg-white/10 text-gray-200 text-[10px] font-bold uppercase">
                        {rep.status}
                      </span>
                      <span className="text-[11px] text-gray-400 font-mono">
                        {rep.created_at ? new Date(rep.created_at).toLocaleString() : ''}
                      </span>
                    </div>
                  </div>
                  <div className="text-xs text-gray-300 flex flex-wrap gap-x-4 gap-y-1">
                    <span>
                      Reported:{' '}
                      <strong className="text-white">
                        @{target?.username || target?.full_name || rep.reported_id}
                      </strong>{' '}
                      {target?.country_code ? `(${countryLabel(target.country_code, target.country_name, true)})` : ''}{' '}
                      {target?.age_tier ? `• ${tierLabel(target.age_tier)}` : ''}
                    </span>
                    <span>
                      By:{' '}
                      <strong className="text-gray-200">
                        @{reporter?.username || reporter?.full_name || rep.reporter_id}
                      </strong>
                    </span>
                  </div>
                  {rep.details && (
                    <p className="text-xs text-gray-200 bg-black/50 border border-white/10 rounded-xl p-2.5">
                      {rep.details}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {target && (
                      <button
                        type="button"
                        onClick={() => openUserInspectorModal(target)}
                        className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-200 text-[11px] font-black"
                      >
                        Inspect Reported User
                      </button>
                    )}
                    {target && (
                      <button
                        type="button"
                        onClick={() => setSuspendModalUser(target)}
                        className="px-3 py-1.5 rounded-lg bg-red-600/30 hover:bg-red-600/50 border border-red-500/50 text-red-200 text-[11px] font-black"
                      >
                        {hasAnySuspension(target) ? 'Manage Suspension' : 'Suspend User'}
                      </button>
                    )}
                    {rep.status === 'open' && (
                      <>
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(rep.id, 'resolved')}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-200 text-[11px] font-black"
                        >
                          Mark Resolved
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleResolveReport(rep.id, 'dismissed')}
                          className="px-3 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 border border-white/15 text-gray-300 text-[11px] font-bold"
                        >
                          Dismiss
                        </button>
                      </>
                    )}
                  </div>
                </div>
              )
            })
          )}
        </div>
      ) : loading ? (
        <div className="p-12 text-center text-gray-400 text-sm">Loading User Vault...</div>
      ) : vaultSchemaMissing && (kindFilter === 'ai' || kindFilter === 'cf_bucket' || kindFilter === 'relay') ? (
        <div className="p-8 text-center bg-rose-950/20 border border-rose-500/40 rounded-2xl space-y-3">
          <div className="text-base font-black text-rose-300">Schema Action Needed</div>
          <p className="text-xs text-gray-200 font-mono max-w-2xl mx-auto leading-relaxed bg-black/50 border border-rose-500/25 rounded-xl p-3">
            {vaultDiagnostic || 'A required profile column was not found in the schema cache. Open System Health (🩺) in the sidebar for the 1-tap copyable SQL fix.'}
          </p>
        </div>
      ) : (
        <>
          {/* ALWAYS-VISIBLE GOLD RELAY COMPLETION BAR WHENEVER seeded < 100 OR ready < 100 OR locationsSynced < 100 */}
          {kindFilter === 'relay' &&
            (vaultCounts.relay < 100 ||
              vaultCounts.relayReady < 100 ||
              vaultCounts.relayLocationsSynced < 100) && (
              <div className="rounded-2xl border border-amber-400/55 bg-gradient-to-r from-amber-500/20 via-[#151109] to-[#0B0B12] p-4 sm:p-5 shadow-[0_0_30px_rgba(245,196,81,0.14)] flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                <div className="space-y-1.5 min-w-0">
                  <div className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
                    <span>⚡ Relay Completion Bar</span>
                  </div>
                  <div className="text-xs sm:text-sm font-black text-white">
                    Seeded: <span className="text-amber-300">{vaultCounts.relay} / 100</span> • Color Avatars &amp; Locations Ready:{' '}
                    <span className="text-emerald-300">
                      {Math.min(vaultCounts.relayReady, vaultCounts.relayLocationsSynced)} / 100
                    </span>
                  </div>
                  <p className="text-[11px] text-gray-300">
                    Auto-loops safe 5-profile batches repairing R001–R050 &amp; creating R051–R100, uploading 100 distinct Color Monogram PNG/WebP Avatars + synced static countries/cities, and publishing all 100 / 100 to Adult Explore &amp; Find.
                  </p>
                  {seedProgress.kind === 'admin_relay' && seedProgress.total > 0 && (
                    <div className="space-y-1.5 pt-1 max-w-lg">
                      <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-amber-400 transition-all duration-300"
                          style={{ width: `${Math.round((seedProgress.current / seedProgress.total) * 100)}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-gray-300">
                        {seedProgress.current}/{seedProgress.total} · {seedProgress.created} created · {seedProgress.updated} repaired/updated
                        {seedProgress.errors > 0 ? ` · ${seedProgress.errors} errors` : ''}
                      </div>
                      {seedProgress.lastError && (
                        <div className="text-[11px] text-rose-300 font-mono bg-rose-950/40 border border-rose-500/30 rounded-lg px-2.5 py-1">
                          {seedProgress.lastError}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  disabled={seedProgress.active || photoBatchBusy}
                  onClick={() => void runAutoSeed('admin_relay')}
                  className="px-4 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 hover:brightness-105 text-black font-black text-xs whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_20px_rgba(245,196,81,0.35)] disabled:opacity-50"
                >
                  {seedProgress.active && seedProgress.kind === 'admin_relay'
                    ? `Seeding ${seedProgress.current}/${seedProgress.total}...`
                    : '🚀 Continue & Complete All 100 Relay Accounts'}
                </button>
              </div>
            )}

          {/* ALWAYS-VISIBLE GOLD AI ROSTER COMPLETION BAR WHENEVER seeded < 450 OR locationsSynced < 450 OR photosReady < 450 */}
          {kindFilter === 'ai' &&
            (vaultCounts.ai < 450 ||
              vaultCounts.aiLocationsSynced < 450 ||
              vaultCounts.aiReady < 450) && (
              <div className="rounded-2xl border border-amber-400/55 bg-gradient-to-r from-amber-500/20 via-[#151109] to-[#0B0B12] p-4 sm:p-5 shadow-[0_0_30px_rgba(245,196,81,0.14)] flex flex-col gap-3.5">
                <div className="space-y-2 min-w-0">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <div className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-amber-300">
                        <span>⚡ AI Roster Completion &amp; Cloudflare Neuron Command</span>
                      </div>
                      <span className="px-2.5 py-0.5 rounded-full bg-sky-500/20 border border-sky-400/50 text-[10px] font-black uppercase tracking-wider text-sky-200">
                        Roster Filter: 450 White (US/EU) Only
                      </span>
                    </div>
                    <select
                      value={photoProvider}
                      onChange={(e) => setPhotoProvider(e.target.value as 'auto' | 'cloudflare' | 'magic_hour')}
                      disabled={photoBatchBusy}
                      className="rounded-lg bg-black/70 border border-white/15 px-2.5 py-1 text-[11px] font-bold text-white outline-none focus:border-amber-400"
                    >
                      <option value="auto">Auto (Cloudflare Free First → Magic Hour)</option>
                      <option value="cloudflare">Cloudflare FLUX.1 (Free $0)</option>
                      <option value="magic_hour">Magic Hour</option>
                    </select>
                  </div>
                  <div className="text-xs sm:text-sm font-black text-white">
                    Seeded: <span className="text-amber-300">{vaultCounts.ai} / 450</span> • Locations Synced:{' '}
                    <span className="text-sky-300">{vaultCounts.aiLocationsSynced} / 450</span> • Real Photos Ready:{' '}
                    <span className="text-emerald-300">{vaultCounts.aiReady} / 450</span>
                  </div>
                  {aiCreditMeta && (
                    <div className="flex flex-wrap gap-1.5 text-[10px] font-black">
                      <span className={`px-2.5 py-1 rounded-full border ${aiCreditMeta.cfOk ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-300' : 'bg-rose-500/15 border-rose-400/40 text-rose-300'}`}>
                        Cloudflare Workers AI: {aiCreditMeta.cfOk ? 'OK' : 'MISSING'} • ~{aiCreditMeta.neuronsUsed.toLocaleString()} / {aiCreditMeta.neuronsLimit.toLocaleString()} Free Neurons
                      </span>
                      <span className="px-2.5 py-1 rounded-full border bg-sky-500/15 border-sky-400/40 text-sky-200">
                        Magic Hour: {aiCreditMeta.magicHourDetail}
                      </span>
                      <span className="px-2.5 py-1 rounded-full border bg-purple-500/15 border-purple-400/40 text-purple-200">
                        Groq: {aiCreditMeta.groqOk ? 'OK / Auto-Failover' : 'Auto-Failover Active'}
                      </span>
                      <span className="px-2.5 py-1 rounded-full border bg-amber-500/15 border-amber-400/40 text-amber-200">
                        🤖 Help Bot Coins Earned: {aiCreditMeta.helpBotCoins} ({aiCreditMeta.helpBotQuestions} Qs)
                      </span>
                    </div>
                  )}
                  <p className="text-[11px] text-gray-300">
                    Generates candid, authentic smartphone portraits in safe 4-image micro-batches (zero Vercel 504 timeouts) using Cloudflare FLUX.1 free daily tier ($0) and flips <code className="text-emerald-300">persona_is_ready = true</code> immediately.
                  </p>
                  {seedProgress.kind === 'groq_ai' && seedProgress.total > 0 && (
                    <div className="space-y-1.5 pt-1 max-w-lg">
                      <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-amber-400 transition-all duration-300"
                          style={{ width: `${Math.round((seedProgress.current / seedProgress.total) * 100)}%` }}
                        />
                      </div>
                      <div className="text-[11px] text-gray-300">
                        {seedProgress.current}/{seedProgress.total} · {seedProgress.created} created · {seedProgress.updated} repaired/updated
                        {seedProgress.errors > 0 ? ` · ${seedProgress.errors} errors` : ''}
                      </div>
                      {seedProgress.lastError && (
                        <div className="text-[11px] text-rose-300 font-mono bg-rose-950/40 border border-rose-500/30 rounded-lg px-2.5 py-1">
                          {seedProgress.lastError}
                        </div>
                      )}
                    </div>
                  )}
                  {photoLoopProgress && (
                    <div className="space-y-1.5 pt-1 max-w-xl">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-bold text-emerald-200">
                        <span>
                          Generated: {photoLoopProgress.generated} / {photoLoopProgress.total} • Free Daily Neurons Used: ~{photoLoopProgress.neuronsUsed.toLocaleString()} / {photoLoopProgress.neuronsLimit.toLocaleString()}
                        </span>
                        {photoBatchBusy && (
                          <button
                            type="button"
                            onClick={() => {
                              photoStopRef.current = true
                            }}
                            className="text-rose-300 hover:text-rose-200 font-black cursor-pointer"
                          >
                            ⏸ Pause After Batch
                          </button>
                        )}
                      </div>
                      <div className="h-2 w-full rounded-full bg-white/10 overflow-hidden">
                        <div
                          className="h-full bg-gradient-to-r from-emerald-400 to-cyan-400 transition-all duration-300"
                          style={{
                            width: `${Math.min(100, Math.round((photoLoopProgress.generated / Math.max(1, photoLoopProgress.total)) * 100))}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}
                  {photoBatchStatus && (
                    <div className="text-[11px] text-emerald-300 font-mono bg-emerald-950/40 border border-emerald-500/30 rounded-lg px-2.5 py-1.5 max-w-xl">
                      {photoBatchStatus}
                    </div>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={seedProgress.active || photoBatchBusy}
                    onClick={() => void runMagicHourPhotoBatch('cloudflare')}
                    className="px-4 py-3 rounded-xl bg-gradient-to-r from-emerald-400 via-teal-400 to-cyan-400 hover:brightness-105 text-black font-black text-xs whitespace-nowrap cursor-pointer shadow-[0_0_20px_rgba(52,211,153,0.35)] disabled:opacity-50"
                  >
                    {photoBatchBusy
                      ? 'Generating Free Portraits (Safe 4-Image Batches)...'
                      : '⚡ Generate Remaining Portraits Free (Cloudflare AI)'}
                  </button>
                  <button
                    type="button"
                    disabled={seedProgress.active || photoBatchBusy}
                    onClick={() => void runMagicHourPhotoBatch()}
                    className="px-4 py-3 rounded-xl bg-gradient-to-r from-fuchsia-600 to-purple-600 hover:brightness-110 text-white font-black text-xs whitespace-nowrap cursor-pointer shadow-[0_0_20px_rgba(192,38,211,0.35)] disabled:opacity-50"
                  >
                    🎨 Run Selected Provider ({photoProvider === 'auto' ? 'Auto' : photoProvider === 'cloudflare' ? 'Cloudflare' : 'Magic Hour'})
                  </button>
                  <button
                    type="button"
                    disabled={seedProgress.active || photoBatchBusy}
                    onClick={() => void runSyncBucketPhotos()}
                    className="px-4 py-3 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-amber-200 font-black text-xs whitespace-nowrap cursor-pointer disabled:opacity-50"
                  >
                    📥 Sync Uploaded Bucket Photos
                  </button>
                  <button
                    type="button"
                    disabled={seedProgress.active || photoBatchBusy}
                    onClick={() => void runAutoSeed('groq_ai')}
                    className="px-4 py-3 rounded-xl bg-gradient-to-r from-amber-400 to-yellow-500 hover:brightness-105 text-black font-black text-xs whitespace-nowrap cursor-pointer shadow-[0_0_20px_rgba(245,196,81,0.35)] disabled:opacity-50"
                  >
                    {seedProgress.active && seedProgress.kind === 'groq_ai'
                      ? `Seeding ${seedProgress.current}/${seedProgress.total}...`
                      : '🚀 Repair & Seed All 450 Personas'}
                  </button>
                </div>
              </div>
            )}

          {/* CLOUDFLARE PERSONAS BUCKET SUB-FILTER & 1-TAP 4-BUCKET SYNC PANEL */}
          {kindFilter === 'cf_bucket' && (
            <div className="rounded-2xl border border-cyan-400/50 bg-gradient-to-r from-cyan-500/15 via-[#0B141A] to-[#0B0B12] p-4 sm:p-5 shadow-[0_0_30px_rgba(34,211,238,0.14)] space-y-3.5">
              <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                <div className="space-y-1 min-w-0">
                  <div className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-[0.2em] text-cyan-300">
                    <span>☁️ Cloudflare Workers AI Bucket Personas · Strictly 18+ Adult Only</span>
                  </div>
                  <div className="text-xs sm:text-sm font-black text-white">
                    Total Live: <span className="text-cyan-300">{vaultCounts.cfBucket}</span> • Ready in Global Chat:{' '}
                    <span className="text-emerald-300">{vaultCounts.cfBucketReady}</span> • Text Engine:{' '}
                    <span className="text-teal-300 font-mono">Llama-4-Scout → Gemma-4-26B</span>
                  </div>
                  <p className="text-[11px] text-gray-300">
                    Isolated from Real Users, AI Personas, and Relay Accounts. Upload new portraits into{' '}
                    <code className="text-cyan-200">white-women</code>, <code className="text-cyan-200">black-girls</code>,{' '}
                    <code className="text-cyan-200">white-men</code>, or <code className="text-cyan-200">black-boys</code> /{' '}
                    <code className="text-cyan-200">black-men</code> in Storage, then tap Sync to import ONLY new photos with zero duplicates.
                  </p>
                </div>
                <button
                  type="button"
                  disabled={cfSyncBusy}
                  onClick={() => void runSyncCfBucketPersonas()}
                  className="px-4 py-3 rounded-xl bg-gradient-to-r from-cyan-400 to-teal-400 hover:brightness-105 text-black font-black text-xs whitespace-nowrap shrink-0 cursor-pointer shadow-[0_0_20px_rgba(34,211,238,0.35)] disabled:opacity-50"
                >
                  {cfSyncBusy ? '⏳ Syncing 4 Buckets...' : '📥 Sync New Images From 4 Buckets'}
                </button>
              </div>

              {/* Live Bucket Sub-Filter Pills */}
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                {(
                  [
                    { id: 'all', label: `All (${vaultCounts.cfBucket})` },
                    { id: 'white-women', label: `white-women (${vaultCounts.cfBuckets['white-women']}) · 45–55` },
                    { id: 'black-girls', label: `black-girls (${vaultCounts.cfBuckets['black-girls']}) · 20–30` },
                    { id: 'white-men', label: `white-men (${vaultCounts.cfBuckets['white-men']}) · 40–60` },
                    { id: 'black-men', label: `black-men (${vaultCounts.cfBuckets['black-men']}) · 20–25` },
                  ] as const
                ).map((pill) => (
                  <button
                    key={pill.id}
                    type="button"
                    onClick={() => setCfBucketFilter(pill.id)}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-black border transition cursor-pointer ${
                      cfBucketFilter === pill.id
                        ? 'bg-cyan-400 text-black border-cyan-300 shadow-sm'
                        : 'bg-black/40 text-cyan-100 border-cyan-500/25 hover:bg-cyan-500/15'
                    }`}
                  >
                    {pill.label}
                  </button>
                ))}
              </div>

              {cfSyncStatus && (
                <div className="text-[11px] text-cyan-200 font-mono bg-cyan-950/40 border border-cyan-500/30 rounded-lg px-3 py-2">
                  {cfSyncStatus}
                </div>
              )}
            </div>
          )}

          {users.length === 0 ? (
            <div className="p-10 text-center bg-[#0D0D12] border border-white/10 rounded-2xl space-y-3">
              <div className="text-gray-400 text-sm">
                {kindFilter === 'relay' && !search.trim()
                  ? 'No Relay accounts seeded yet — tap "Repair & Finish Seeding (100)" above to launch.'
                  : kindFilter === 'ai' && !search.trim()
                  ? 'No AI Personas seeded yet — tap "Repair & Finish Seeding (450)" above to launch.'
                  : kindFilter === 'cf_bucket' && !search.trim()
                  ? 'No Cloudflare Bucket Personas in this filter yet — tap "📥 Sync New Images From 4 Buckets" above.'
                  : 'No matching user accounts found.'}
              </div>
            </div>
          ) : (
        <div className="space-y-4">
          {users.map((u) => {
            const coinsVal = Math.max(Number(u.coins || 0), Number(u.coin_balance || 0))
            const ghsVal = Number(u.affiliate_available_balance ?? 0)
            const withdrawnVal = Number(u.affiliate_total_withdrawn ?? 0)
            const pendingVal = Number(u.affiliate_pending_withdrawal ?? 0)
            const commRate = Math.round(Number(u.custom_commission_rate || 0.5) * 100)
            const isWalletFrozen = Boolean(u.wallet_frozen || u.is_wallet_frozen)
            const muteIso = u.muted_until || u.shadow_muted_until || null
            const muteMsLeft = muteIso ? new Date(muteIso).getTime() - Date.now() : 0
            const isShadowMuted = muteMsLeft > 0
            const mutedHoursLeft = isShadowMuted ? Math.max(1, Math.ceil(muteMsLeft / 3600000)) : 0
            const isExplorePinned = Boolean(u.explore_pinned || u.is_pinned_explore)
            const pres = formatPresenceStatus(u)

            return (
              <div
                key={u.id}
                className={`bg-[#0D0D12] border rounded-2xl p-4 sm:p-5 transition space-y-3 ${
                  hasAnySuspension(u)
                    ? 'border-red-500/60 bg-red-950/10'
                    : pres.isOnlineNow
                    ? 'border-emerald-500/40 hover:border-emerald-500/60'
                    : u.persona_kind === 'cf_bucket'
                    ? 'border-cyan-500/30 hover:border-cyan-400/50'
                    : 'border-white/10 hover:border-white/20'
                }`}
              >
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="flex items-start sm:items-center gap-3.5 min-w-0">
                    <div className="relative shrink-0">
                      <img
                        src={
                          u.avatar_url ||
                          `https://ui-avatars.com/api/?name=${encodeURIComponent(
                            u.full_name || u.username || 'U'
                          )}&background=random`
                        }
                        className="w-12 h-12 rounded-2xl object-cover border border-white/15 shrink-0"
                        alt=""
                      />
                      {pres.isOnlineNow && (
                        <span
                          className="w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-[#0D0D12] absolute -bottom-0.5 -right-0.5 shadow-lg shadow-emerald-500/60"
                          title="Online Right Now"
                        />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="font-black text-white text-sm sm:text-base truncate">
                          {u.full_name || 'Citizen'}
                        </span>
                        <span className="text-xs text-amber-400 font-mono">
                          @{u.username || 'user'}
                        </span>
                        {u.persona_kind === 'cf_bucket' && (
                          <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-200 border border-cyan-400/50 text-[10px] font-black">
                            ☁️ CF Persona{u.persona_bucket ? ` · ${u.persona_bucket}` : ''}
                          </span>
                        )}
                        {u.age && u.persona_kind === 'cf_bucket' && (
                          <span className="px-2 py-0.5 rounded bg-teal-500/20 text-teal-200 border border-teal-400/40 text-[10px] font-black">
                            Age {u.age}
                          </span>
                        )}
                        {pres.isOnlineNow ? (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 border border-emerald-500/50 text-[10px] font-black flex items-center gap-1">
                            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-ping" />
                            🟢 ONLINE NOW
                          </span>
                        ) : pres.secondsAgo <= 900 ? (
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-black">
                            🟡 ACTIVE RECENTLY
                          </span>
                        ) : null}
                        <span className="px-2 py-0.5 rounded bg-white/5 text-gray-300 border border-white/10 text-[10px] font-mono font-bold">
                          📍 Currently inside: {pres.pillarLabel} • {pres.timeAgoLabel}
                        </span>
                        {u.allow_early_payout_override && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/60 text-[10px] font-black">
                            ⚡ 1-TIME EARLY PAYOUT PASS ACTIVE
                          </span>
                        )}
                        {u.is_verified && (
                          <span className="px-2 py-0.5 rounded bg-cyan-500/20 text-cyan-300 border border-cyan-500/40 text-[10px] font-black">
                            ✓ VERIFIED TICK
                          </span>
                        )}
                        {isWalletFrozen && (
                          <span className="px-2 py-0.5 rounded bg-rose-600/25 text-rose-200 border border-cyan-300/60 text-[10px] font-black shadow-[0_0_12px_rgba(244,63,94,0.45)]">
                            ❄️ WALLET FROZEN
                          </span>
                        )}
                        {isShadowMuted && (
                          <span className="px-2 py-0.5 rounded bg-purple-600/25 text-purple-200 border border-purple-400/60 text-[10px] font-black">
                            🔇 MUTED ({mutedHoursLeft}h left)
                          </span>
                        )}
                        {isExplorePinned && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/25 text-amber-200 border border-amber-400/70 text-[10px] font-black shadow-[0_0_12px_rgba(245,158,11,0.4)]">
                            📌 PINNED IN EXPLORE
                          </span>
                        )}
                        {withdrawnVal > 0 && (
                          <span className="px-2 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 text-[10px] font-mono font-bold">
                            Withdrawn: GH₵ {withdrawnVal.toFixed(2)}
                          </span>
                        )}
                        {pendingVal > 0 && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-mono font-bold">
                            Pending: GH₵ {pendingVal.toFixed(2)}
                          </span>
                        )}
                        {u.has_p2_exam_certificate && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-black">
                            🎓 P2 CERTIFIED
                          </span>
                        )}
                        {u.is_pinned_explore && (
                          <span className="px-2 py-0.5 rounded bg-pink-500/20 text-pink-300 text-[10px] font-black">
                            📌 EXPLORE PINNED
                          </span>
                        )}
                        <span className="px-2 py-0.5 rounded bg-cyan-500/15 border border-cyan-500/35 text-cyan-200 text-[10px] font-bold">
                          {u.country_code
                            ? countryLabel(u.country_code, u.country_name, true)
                            : u.location || '🌍 Unsynced'}
                        </span>
                        {u.location_timezone_mismatch && (
                          <span className="px-2 py-0.5 rounded bg-amber-500/25 border border-amber-400/60 text-amber-200 text-[10px] font-black">
                            ⚠️ VPN/Mismatch
                          </span>
                        )}
                        {(u.age_tier || u.date_of_birth) && (
                          <span className="px-2 py-0.5 rounded bg-indigo-500/20 border border-indigo-400/40 text-indigo-200 text-[10px] font-bold">
                            {tierLabel(u.age_tier || tierForDob(u.date_of_birth))}
                          </span>
                        )}
                        {u.gender && (
                          <span className="px-2 py-0.5 rounded bg-white/10 text-gray-200 text-[10px] font-bold capitalize">
                            {u.gender}
                          </span>
                        )}
                        <span
                          className={`px-2 py-0.5 rounded text-[10px] font-black ${
                            u.is_face_verified || u.face_verification_status === 'verified'
                              ? 'bg-emerald-500/20 border border-emerald-400/50 text-emerald-300'
                              : u.face_verification_status === 'pending_review'
                              ? 'bg-amber-500/20 border border-amber-400/50 text-amber-200'
                              : u.face_verification_status === 'rejected'
                              ? 'bg-red-500/20 border border-red-400/50 text-red-300'
                              : 'bg-zinc-800 border border-white/10 text-zinc-400'
                          }`}
                        >
                          {u.is_face_verified || u.face_verification_status === 'verified'
                            ? '✓ Face Verified'
                            : u.face_verification_status === 'pending_review'
                            ? '⏳ Pending Review'
                            : u.face_verification_status === 'rejected'
                            ? '✕ Rejected'
                            : 'Unverified'}
                        </span>
                        {hasAnySuspension(u) ? (
                          <span
                            className="px-2.5 py-0.5 rounded-full bg-red-600/90 border border-red-400 text-white text-[10px] font-black uppercase animate-pulse shadow-sm shadow-red-600/40"
                            title={u.suspension_reason || DEFAULT_SUSPENSION_REASON}
                          >
                            🚫 SUSPENDED ({formatSuspendedPillarsBadge(u) || 'ALL PILLARS'})
                            {u.suspension_reason ? ` — ${u.suspension_reason}` : ''}
                          </span>
                        ) : (
                          <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 text-[10px] font-black uppercase">
                            🟢 ACTIVE
                          </span>
                        )}
                        {u.is_banned && !hasAnySuspension(u) && (
                          <span className="px-2 py-0.5 rounded bg-red-600 text-white text-[10px] font-black uppercase">
                            BANNED
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400 font-mono break-all mt-1">
                        <span className="text-white font-bold">{u.email || 'No email'}</span>
                        <span className="px-2.5 py-0.5 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-300 font-mono font-black text-xs shadow-sm">
                          🔑 Password: {u.account_password || 'Not Set'}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopyCredentials(u)}
                          className="px-2.5 py-0.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/50 text-emerald-300 font-black text-[11px] flex items-center gap-1 transition"
                          title="Copy Email & Password for WhatsApp/Email"
                        >
                          📋 Copy Credentials
                        </button>
                        <button
                          type="button"
                          onClick={() => openUserInspectorModal(u)}
                          className="px-2.5 py-0.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-200 font-black text-[11px] flex items-center gap-1 transition"
                        >
                          🔄 Regenerate / Custom Password
                        </button>
                        <span>
                          • Affiliate Code:{' '}
                          <span className="text-emerald-400">{u.affiliate_code || 'N/A'}</span> •
                          Commission: <span className="text-amber-300 font-bold">{commRate}%</span>
                        </span>
                      </div>

                      {/* #10 & #11 Live Coin & Affiliate Balance Bar with + / - / Set Exact */}
                      <div className="flex flex-wrap items-center gap-2 mt-2">
                        <div className="flex items-center gap-1 bg-black/60 border border-amber-500/30 rounded-lg px-2.5 py-1 text-xs">
                          <span className="text-amber-300 font-mono font-black">
                            🪙 {coinsVal.toLocaleString()} Coins
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQuickBalanceEdit(u, 'coins', 'add')}
                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black text-[10px]"
                          >
                            + Coins
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickBalanceEdit(u, 'coins', 'deduct')}
                            className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 font-black text-[10px]"
                          >
                            - Coins
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickBalanceEdit(u, 'coins', 'set')}
                            className="px-1.5 py-0.5 rounded bg-white/10 text-gray-200 font-black text-[10px]"
                          >
                            Set Exact
                          </button>
                        </div>

                        <div className="flex items-center gap-1 bg-black/60 border border-emerald-500/30 rounded-lg px-2.5 py-1 text-xs">
                          <span className="text-emerald-400 font-mono font-black">
                            💼 GH₵ {ghsVal.toFixed(2)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleQuickBalanceEdit(u, 'ghs', 'add')}
                            className="px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-300 font-black text-[10px]"
                          >
                            + GH₵
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickBalanceEdit(u, 'ghs', 'deduct')}
                            className="px-1.5 py-0.5 rounded bg-red-500/20 text-red-300 font-black text-[10px]"
                          >
                            - GH₵
                          </button>
                          <button
                            type="button"
                            onClick={() => handleQuickBalanceEdit(u, 'ghs', 'set')}
                            className="px-1.5 py-0.5 rounded bg-white/10 text-gray-200 font-black text-[10px]"
                          >
                            Set Exact
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* SUPREME PER-USER ACTION TOOLBAR (#12–#20, #24, #26 + VIP BEAM, EARLY PAYOUT PASS, FLASH UPGRADE, MILESTONE BONUS) */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {/* 👑 Send Private Top-Screen Message */}
                    <button
                      type="button"
                      onClick={() => setVipBeamUser(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-500/30 to-yellow-500/20 hover:from-amber-500/50 hover:to-yellow-500/40 border border-amber-400/60 text-amber-200 text-[11px] font-black flex items-center gap-1 shadow-sm shadow-amber-500/20 transition"
                    >
                      👑 Send Private Top-Screen Message
                    </button>

                    {/* ⚡ Grant 1-Time Early Payout Pass */}
                    <button
                      type="button"
                      onClick={() => handleToggleEarlyPayoutPass(u)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-black flex items-center gap-1 transition ${
                        u.allow_early_payout_override
                          ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/40'
                          : 'bg-amber-500/15 hover:bg-amber-500/30 border-amber-500/40 text-amber-300'
                      }`}
                    >
                      {u.allow_early_payout_override
                        ? '⚡ Revoke Early Payout Pass'
                        : '⚡ Grant 1-Time Early Payout Pass'}
                    </button>

                    {/* 🎯 Beam Pillar 2 VIP Invitation */}
                    <button
                      type="button"
                      onClick={() => handleBeamFlashUpgrade(u, 'P2')}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 text-[11px] font-black flex items-center gap-1 transition"
                    >
                      🎯 Beam Pillar 2 VIP Invitation
                    </button>

                    {/* 🏆 Award Instant Milestone Bonus */}
                    <button
                      type="button"
                      onClick={() => setMilestoneBonusUser(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 text-[11px] font-black flex items-center gap-1 transition"
                    >
                      🏆 Award Instant Milestone Bonus
                    </button>

                    {/* User Inspector & Password Manager Modal Trigger */}
                    <button
                      type="button"
                      onClick={() => openUserInspectorModal(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/50 text-amber-300 text-[11px] font-black flex items-center gap-1"
                    >
                      <KeyRound className="w-3.5 h-3.5" /> Inspect & Password
                    </button>

                    {/* NEW: Per-User Activity & Money Ledger Drawer */}
                    <button
                      type="button"
                      onClick={() => setHistoryDrawerUser(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-200 text-[11px] font-black flex items-center gap-1"
                    >
                      📜 Inspect History
                    </button>

                    {/* Face Verification Approve / Reject / Reset */}
                    <button
                      type="button"
                      disabled={busyKey === `${u.id}:face`}
                      onClick={() => void handleFaceVerificationAction(u, 'approve')}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/40 text-emerald-300 text-[11px] font-bold disabled:opacity-50"
                    >
                      ✓ Approve Verification
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `${u.id}:face`}
                      onClick={() => void handleFaceVerificationAction(u, 'reject')}
                      className="px-2.5 py-1.5 rounded-lg bg-rose-500/15 hover:bg-rose-500/30 border border-rose-500/40 text-rose-300 text-[11px] font-bold disabled:opacity-50"
                    >
                      ✕ Reject
                    </button>
                    <button
                      type="button"
                      disabled={busyKey === `${u.id}:face`}
                      onClick={() => void handleFaceVerificationAction(u, 'reset')}
                      className="px-2.5 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/15 text-gray-300 text-[11px] font-bold disabled:opacity-50"
                    >
                      ↺ Reset Verification
                    </button>

                    {/* #12 Freeze/Unfreeze Wallet */}
                    <button
                      type="button"
                      onClick={() => void handleToggleFreezeWallet(u)}
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-bold ${
                        isWalletFrozen
                          ? 'bg-rose-600/25 hover:bg-rose-600/35 border-rose-400/50 text-rose-200'
                          : 'bg-blue-500/15 hover:bg-blue-500/30 border-blue-500/30 text-blue-300'
                      }`}
                    >
                      {isWalletFrozen ? '🔓 Unfreeze Wallet' : '❄️ Freeze Wallet'}
                    </button>

                    {/* #13 Verified Tick Badge */}
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateUserField(
                          u,
                          { is_verified: !u.is_verified },
                          u.is_verified ? 'Verified tick revoked' : 'Verified badge granted!'
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/30 text-cyan-300 text-[11px] font-bold"
                    >
                      {u.is_verified ? 'Revoke Tick' : '✓ Grant Verified'}
                    </button>

                    {/* #14 Unlock Any P2 Course (preserved!) */}
                    <button
                      type="button"
                      onClick={() => setCourseGrantUser(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-emerald-500/15 hover:bg-emerald-500/30 border border-emerald-500/30 text-emerald-300 text-[11px] font-bold"
                    >
                      📚 Unlock P2 Course
                    </button>

                    {/* NEW: Grant / Revoke Course Multi-Product Catalog Modal */}
                    <button
                      type="button"
                      onClick={() => setCatalogGrantUser(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 text-[11px] font-black"
                    >
                      🎓 Grant Course
                    </button>

                    {/* #15 Force-Issue or Revoke P2 Certificate */}
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateUserField(
                          u,
                          {
                            has_p2_exam_certificate: !u.has_p2_exam_certificate,
                            p2_certificate_issued_at: !u.has_p2_exam_certificate
                              ? new Date().toISOString()
                              : null
                          },
                          !u.has_p2_exam_certificate
                            ? 'Pillar 2 Exam Certificate of Distinction Issued!'
                            : 'Pillar 2 Certificate Revoked'
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/30 text-amber-300 text-[11px] font-bold"
                    >
                      {u.has_p2_exam_certificate ? 'Revoke Cert' : '🎓 Issue P2 Cert'}
                    </button>

                    {/* #16 Custom Commission Rate Override (50% / 60% / 70%) */}
                    <select
                      value={String(u.custom_commission_rate || 0.5)}
                      onChange={(e) =>
                        handleUpdateUserField(
                          u,
                          { custom_commission_rate: Number(e.target.value) },
                          `VIP Commission Rate set to ${Math.round(Number(e.target.value) * 100)}%!`
                        )
                      }
                      className="bg-black border border-amber-500/40 rounded-lg px-2 py-1.5 text-[11px] font-bold text-amber-300"
                    >
                      <option value="0.5">50% Comm</option>
                      <option value="0.6">60% VIP Comm</option>
                      <option value="0.7">70% Elite Comm</option>
                    </select>

                    {/* #17 Shadow-Mute 24h */}
                    <button
                      type="button"
                      onClick={() => void handleToggleMute24h(u, Boolean(isShadowMuted))}
                      className="px-2.5 py-1.5 rounded-lg bg-purple-500/15 hover:bg-purple-500/30 border border-purple-500/30 text-purple-300 text-[11px] font-bold"
                    >
                      {isShadowMuted ? '🔊 Unmute' : '🔇 Mute 24h'}
                    </button>

                    {/* #24 Pin to Explore */}
                    <button
                      type="button"
                      onClick={() => void handleTogglePinExplore(u, isExplorePinned)}
                      className="px-2.5 py-1.5 rounded-lg bg-pink-500/15 hover:bg-pink-500/30 border border-pink-500/30 text-pink-300 text-[11px] font-bold"
                    >
                      {isExplorePinned ? '📌 Unpin Explore' : '📌 Pin Explore'}
                    </button>

                    {/* #26 Hide from Spatial Radar */}
                    <button
                      type="button"
                      onClick={() =>
                        handleUpdateUserField(
                          u,
                          { hide_from_radar: !u.hide_from_radar },
                          !u.hide_from_radar ? 'Hidden from Spatial Radar' : 'Visible on Radar'
                        )
                      }
                      className="px-2.5 py-1.5 rounded-lg bg-white/10 hover:bg-white/15 text-gray-300 text-[11px] font-bold"
                    >
                      {u.hide_from_radar ? '👁️ Show on Radar' : '🙈 Hide Radar'}
                    </button>

                    {/* #18 Force Logout Session */}
                    <button
                      type="button"
                      onClick={() => handleForceLogout(u)}
                      className="px-2.5 py-1.5 rounded-lg bg-orange-500/15 hover:bg-orange-500/30 border border-orange-500/30 text-orange-300 text-[11px] font-bold"
                    >
                      🚪 Kick Session
                    </button>

                    {/* #19 Magic Access / Recovery Link */}
                    <button
                      type="button"
                      onClick={() => handleGenerateMagicLink(u, 'magiclink')}
                      className="px-2.5 py-1.5 rounded-lg bg-indigo-500/15 hover:bg-indigo-500/30 border border-indigo-500/30 text-indigo-300 text-[11px] font-bold"
                    >
                      🔗 Magic Link
                    </button>

                    {/* Real-Time Per-Pillar Suspend / Manage Access Controls */}
                    {hasAnySuspension(u) ? (
                      <>
                        <button
                          type="button"
                          onClick={() => setSuspendModalUser(u)}
                          className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/35 border border-amber-400/50 text-amber-200 text-[11px] font-black flex items-center gap-1 transition"
                        >
                          ⚙️ Manage Suspension
                        </button>
                        <button
                          type="button"
                          onClick={() => handleUnsuspendUser(u)}
                          className="px-3 py-1.5 rounded-lg bg-emerald-500/25 hover:bg-emerald-500/40 border border-emerald-400/60 text-emerald-200 text-[11px] font-black flex items-center gap-1 shadow-sm shadow-emerald-500/20 transition"
                        >
                          ✅ Restore Access
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setSuspendModalUser(u)}
                        className="px-3 py-1.5 rounded-lg bg-red-600/25 hover:bg-red-600/40 border border-red-500/60 text-red-200 text-[11px] font-black flex items-center gap-1 shadow-sm shadow-red-600/20 transition"
                      >
                        🚫 Suspend / Manage Access
                      </button>
                    )}

                    {/* #20 Hard Delete */}
                    <button
                      type="button"
                      onClick={() => handleTerminate(u.id, u.username || u.email)}
                      className="p-1.5 rounded-lg bg-red-600/20 hover:bg-red-600 text-red-300 hover:text-white transition"
                      title="Hard Delete / Purge Account"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                {/* PHASE 7: 3-PILLAR MATRIX & 1-CLICK GRANT/REVOKE BUTTONS */}
                <ThreePillarMatrixAndControls
                  user={u}
                  onExecutePillarAction={handleExecutePillarAction}
                  busyKey={busyKey}
                />
              </div>
            )
          })}
          {vaultTotalPages > 1 && (
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 px-1">
              <div className="text-xs text-gray-400 font-mono">
                Page <strong className="text-white">{vaultPage}</strong> of{' '}
                <strong className="text-white">{vaultTotalPages}</strong> ·{' '}
                <strong className="text-amber-300">{vaultTotalMatching}</strong> accounts
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={vaultPage <= 1 || loading}
                  onClick={() => setVaultPage((p) => Math.max(1, p - 1))}
                  className="px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 border border-white/15 text-xs font-bold text-white disabled:opacity-40"
                >
                  ← Prev
                </button>
                <button
                  type="button"
                  disabled={vaultPage >= vaultTotalPages || loading}
                  onClick={() => setVaultPage((p) => Math.min(vaultTotalPages, p + 1))}
                  className="px-4 py-2 rounded-xl bg-amber-500 hover:bg-amber-400 text-xs font-black text-black disabled:opacity-40"
                >
                  Next →
                </button>
              </div>
            </div>
          )}
        </div>
          )}
        </>
      )}

      {/* #14 GRANT / UNLOCK PILLAR 2 COURSE MODAL */}
      {courseGrantUser && (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-2xl">
            <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
              <button
                type="button"
                onClick={() => setCourseGrantUser(null)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
              >
                ← Back to Users
              </button>
              <span className="text-[11px] font-black uppercase tracking-widest text-emerald-400">
                📚 Unlock P2 Course
              </span>
              <button
                type="button"
                onClick={() => setCourseGrantUser(null)}
                className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-4">
              <h3 className="font-black text-base text-emerald-400">
                📚 Unlock Pillar 2 Course for @{courseGrantUser.username || courseGrantUser.email}
              </h3>
              <p className="text-xs text-gray-400">
                Currently Unlocked:{' '}
                {Array.isArray(courseGrantUser.unlocked_p2_courses) &&
                courseGrantUser.unlocked_p2_courses.length > 0
                  ? courseGrantUser.unlocked_p2_courses.join(', ')
                  : 'None'}
              </p>
              <select
                value={selectedCourseToGrant}
                onChange={(e) => setSelectedCourseToGrant(e.target.value)}
                className="w-full bg-black border border-white/15 rounded-xl px-3.5 py-2.5 text-xs text-white"
              >
                {products.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title} (GH₵ {p.price_ghs})
                  </option>
                ))}
              </select>
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => setCourseGrantUser(null)}
                  className="flex-1 py-2.5 rounded-xl bg-white/10 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiFetch('GRANT_USER_P2_COURSE', {
                        userId: courseGrantUser.id,
                        courseId: selectedCourseToGrant
                      })
                      if (res?.user) {
                        setUsers((prev) =>
                          prev.map((u) => (u.id === courseGrantUser.id ? { ...u, ...res.user } : u))
                        )
                      }
                      toast.success(`Course unlocked in user's vault!`)
                      setCourseGrantUser(null)
                    } catch (err: any) {
                      toast.error(err.message)
                    }
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-emerald-500 text-black font-black text-xs uppercase"
                >
                  Unlock Course Now
                </button>
              </div>
              <button
                type="button"
                onClick={() => setCourseGrantUser(null)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-1.5"
              >
                ← Close &amp; Return to User Vault
              </button>
            </div>
          </div>
        </div>
      )}

      {/* #19 MAGIC ACCESS / RECOVERY LINK MODAL */}
      {generatedLinkModal && (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-2xl">
            <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
              <button
                type="button"
                onClick={() => setGeneratedLinkModal(null)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
              >
                ← Back to Users
              </button>
              <span className="text-[11px] font-black uppercase tracking-widest text-indigo-400">
                🔗 Magic Access Link
              </span>
              <button
                type="button"
                onClick={() => setGeneratedLinkModal(null)}
                className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-4">
              <h3 className="font-black text-base text-indigo-400">
                🔗 Direct Magic Access / Recovery Link for {generatedLinkModal.email}
              </h3>
              <input
                type="text"
                readOnly
                value={generatedLinkModal.link}
                className="w-full bg-black border border-white/15 rounded-xl px-3.5 py-2.5 text-xs font-mono text-gray-200"
              />
              <div className="flex gap-2.5">
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(generatedLinkModal.link)
                    toast.success('Copied magic login link to clipboard!')
                  }}
                  className="flex-1 py-2.5 rounded-xl bg-indigo-500 text-white font-black text-xs uppercase"
                >
                  Copy Link to Send to User
                </button>
                <button
                  type="button"
                  onClick={() => setGeneratedLinkModal(null)}
                  className="px-4 py-2.5 rounded-xl bg-white/10 text-xs font-bold"
                >
                  Close
                </button>
              </div>
              <button
                type="button"
                onClick={() => setGeneratedLinkModal(null)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-1.5"
              >
                ← Close &amp; Return to User Vault
              </button>
            </div>
          </div>
        </div>
      )}

      {/* USER VAULT INSPECTOR & PASSWORD MANAGER MODAL */}
      {inspectorUser && (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-2xl">
            <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
              <button
                type="button"
                onClick={() => setInspectorUser(null)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
              >
                ← Back to Users
              </button>
              <span className="text-[11px] font-black uppercase tracking-widest text-amber-400">
                🔑 User Inspect &amp; Controls
              </span>
              <button
                type="button"
                onClick={() => setInspectorUser(null)}
                className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-3.5 min-w-0">
                  <img
                    src={
                      inspectorUser.avatar_url ||
                      `https://ui-avatars.com/api/?name=${encodeURIComponent(
                        inspectorUser.full_name || inspectorUser.username || 'U'
                      )}&background=random`
                    }
                    className="w-12 h-12 rounded-2xl object-cover border border-amber-500/30 shrink-0"
                    alt=""
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="font-black text-base text-white truncate">
                        {inspectorUser.full_name || 'Citizen'}{' '}
                        <span className="text-amber-400 font-mono text-xs">
                          @{inspectorUser.username || 'user'}
                        </span>
                      </h3>
                      {hasAnySuspension(inspectorUser) ? (
                        <span className="px-2.5 py-0.5 rounded-full bg-red-600/90 border border-red-400 text-white text-[10px] font-black uppercase animate-pulse">
                          🚫 SUSPENDED ({formatSuspendedPillarsBadge(inspectorUser) || 'ALL PILLARS'})
                        </span>
                      ) : (
                        <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 border border-emerald-500/50 text-emerald-300 text-[10px] font-black uppercase">
                          🟢 ACTIVE
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-gray-300 font-mono break-all mt-0.5">
                      {inspectorUser.email || 'No email'}
                    </div>
                    {hasAnySuspension(inspectorUser) && inspectorUser.suspension_reason && (
                      <div className="text-[11px] text-red-300 font-semibold mt-1 bg-red-950/50 border border-red-500/30 rounded-lg px-2.5 py-1">
                        Reason: {inspectorUser.suspension_reason}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Location, Age Tier & Face Verification Panel */}
              <div className="p-4 rounded-2xl bg-cyan-950/20 border border-cyan-500/30 space-y-2.5 text-xs">
                <div className="text-[10px] font-black uppercase tracking-widest text-cyan-300">
                  Location, Age &amp; Face Verification
                </div>
                <div className="grid grid-cols-2 gap-2 text-gray-300">
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Country</span>
                    <strong className="text-white">
                      {inspectorUser.country_code
                        ? countryLabel(inspectorUser.country_code, inspectorUser.country_name, true)
                        : inspectorUser.location || 'Unsynced'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Area / Source</span>
                    <strong className="text-white">
                      {[inspectorUser.city, inspectorUser.region_name].filter(Boolean).join(', ') || '—'}{' '}
                      <span className="text-[10px] text-cyan-300 font-mono">
                        ({inspectorUser.location_source || 'ip_auto'})
                      </span>
                    </strong>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Age Tier / Gender</span>
                    <strong className="text-white capitalize">
                      {tierLabel(inspectorUser.age_tier || tierForDob(inspectorUser.date_of_birth))} •{' '}
                      {inspectorUser.gender || 'Unset'}
                    </strong>
                  </div>
                  <div>
                    <span className="text-gray-500 block text-[10px] uppercase">Face Verification</span>
                    <strong
                      className={
                        inspectorUser.is_face_verified
                          ? 'text-emerald-300'
                          : inspectorUser.face_verification_status === 'pending_review'
                          ? 'text-amber-300'
                          : 'text-gray-300'
                      }
                    >
                      {inspectorUser.is_face_verified
                        ? '✓ Face Verified'
                        : inspectorUser.face_verification_status === 'pending_review'
                        ? '⏳ Pending Review'
                        : inspectorUser.face_verification_status === 'rejected'
                        ? 'Rejected'
                        : 'Unverified'}
                    </strong>
                  </div>
                </div>
                {inspectorUser.location_timezone_mismatch && (
                  <div className="px-2.5 py-1.5 rounded-lg bg-amber-500/20 border border-amber-400/50 text-amber-200 text-[11px] font-bold">
                    ⚠️ Possible VPN/Proxy Mismatch (browser timezone contradicts IP country)
                  </div>
                )}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={busyKey === `${inspectorUser.id}:face`}
                    onClick={() => void handleFaceVerificationAction(inspectorUser, 'approve')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 text-[11px] font-black disabled:opacity-50"
                  >
                    ✓ Approve Verification
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `${inspectorUser.id}:face`}
                    onClick={() => void handleFaceVerificationAction(inspectorUser, 'reject')}
                    className="px-3 py-1.5 rounded-lg bg-rose-500/20 hover:bg-rose-500/35 border border-rose-500/50 text-rose-200 text-[11px] font-black disabled:opacity-50"
                  >
                    ✕ Reject
                  </button>
                  <button
                    type="button"
                    disabled={busyKey === `${inspectorUser.id}:face`}
                    onClick={() => void handleFaceVerificationAction(inspectorUser, 'reset')}
                    className="px-3 py-1.5 rounded-lg bg-zinc-800 hover:bg-zinc-700 border border-white/15 text-gray-200 text-[11px] font-bold disabled:opacity-50"
                  >
                    ↺ Reset Verification
                  </button>
                  {inspectorUser.face_verification_selfie_path && (
                    <button
                      type="button"
                      disabled={loadingSelfie}
                      onClick={() => void handleLoadInspectorSelfie(inspectorUser.id)}
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/40 text-cyan-200 text-[11px] font-bold disabled:opacity-50"
                    >
                      {loadingSelfie ? 'Loading...' : '👁 View Verification Selfie'}
                    </button>
                  )}
                </div>
                {inspectorSelfieUrl && (
                  <div className="pt-2">
                    <img
                      src={inspectorSelfieUrl}
                      alt="Verification selfie"
                      className="w-40 h-40 object-cover rounded-xl border border-cyan-400/40"
                    />
                  </div>
                )}
              </div>

              {/* High-Visibility Credential Badge + 1-Tap Copy Credentials */}
              <div className="p-4 rounded-2xl bg-gradient-to-br from-amber-500/15 via-emerald-500/10 to-black border border-amber-500/40 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="space-y-1">
                    <div className="text-[10px] font-black uppercase tracking-widest text-amber-300">
                      Active Login Credentials
                    </div>
                    <div className="text-xs font-mono text-gray-300">
                      Email: <strong className="text-white">{inspectorUser.email || 'N/A'}</strong>
                    </div>
                    <div className="inline-flex items-center gap-2 px-3 py-1 rounded-xl bg-black/80 border border-amber-400/50 text-amber-300 font-mono font-black text-sm">
                      🔑 Password: {inspectorUser.account_password || 'Not Set'}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => handleCopyCredentials(inspectorUser)}
                    className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider flex items-center gap-1.5 shadow-lg shadow-emerald-500/20"
                  >
                    📋 Copy Credentials
                  </button>
                </div>
              </div>

              {/* 1-Click Admin "🔄 Regenerate / Custom Password" Control */}
              <div className="p-4 rounded-2xl bg-black/70 border border-white/15 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-amber-400">
                    🔄 Regenerate / Custom Password Control
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      const generated = `HP-${Math.floor(100000 + Math.random() * 900000)}`
                      setCustomPasswordInput(generated)
                    }}
                    className="px-3 py-1.5 rounded-xl bg-amber-500/20 hover:bg-amber-500/35 border border-amber-500/40 text-amber-300 font-black text-xs flex items-center gap-1"
                  >
                    🎲 Generate New Password
                  </button>
                </div>

                <p className="text-[11px] text-gray-400">
                  Simultaneously updates Supabase Auth (`auth.users`) AND `public.profiles.account_password` so the user can immediately sign in with their Gmail + this password on any device.
                </p>

                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    type="text"
                    value={customPasswordInput}
                    onChange={(e) => setCustomPasswordInput(e.target.value)}
                    placeholder="Enter custom password or click Generate..."
                    className="flex-1 bg-[#09090E] border border-white/20 focus:border-amber-400 rounded-xl px-3.5 py-2.5 text-sm font-mono font-bold text-white outline-none"
                  />
                  <button
                    type="button"
                    disabled={savingPassword}
                    onClick={() => handleSaveUserPassword(inspectorUser, customPasswordInput)}
                    className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 disabled:opacity-50 text-black font-black text-xs uppercase tracking-wider whitespace-nowrap"
                  >
                    {savingPassword ? 'Saving...' : 'Save Password'}
                  </button>
                </div>
              </div>

              {/* Quick Account Snapshot */}
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 text-xs font-mono">
                <div className="p-2.5 rounded-xl bg-black/50 border border-white/10">
                  <div className="text-[10px] text-gray-500 uppercase">Pillar 1</div>
                  <div className="font-black text-amber-300">
                    {inspectorUser.has_paid_global_chat || inspectorUser.is_paid ? 'UNLOCKED' : 'LOCKED'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/50 border border-white/10">
                  <div className="text-[10px] text-gray-500 uppercase">Pillar 2</div>
                  <div className="font-black text-emerald-400">
                    {inspectorUser.has_paid_pillar2 || inspectorUser.is_pillar2_paid ? 'ACTIVE' : 'LOCKED'}
                  </div>
                </div>
                <div className="p-2.5 rounded-xl bg-black/50 border border-white/10">
                  <div className="text-[10px] text-gray-500 uppercase">Pillar 3</div>
                  <div className="font-black text-purple-400">
                    {inspectorUser.has_paid_pillar3
                      ? `ACTIVE (${inspectorUser.pillar3_tier || 'pro'})`
                      : 'LOCKED'}
                  </div>
                </div>
              </div>

              {/* Executive 1-on-1 VIP Direct Controls inside Inspector Modal */}
              <div className="p-4 rounded-2xl bg-black/70 border border-amber-500/30 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-black uppercase tracking-wider text-amber-300">
                    👑 1-on-1 Executive VIP Controls &amp; Presence
                  </span>
                  <span className="text-[11px] font-mono text-emerald-300 font-bold">
                    📍 Currently inside: {formatPresenceStatus(inspectorUser).pillarLabel} •{' '}
                    {formatPresenceStatus(inspectorUser).timeAgoLabel}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setVipBeamUser(inspectorUser)}
                    className="px-3 py-2 rounded-xl bg-gradient-to-r from-amber-500/30 to-yellow-500/20 hover:from-amber-500/50 hover:to-yellow-500/40 border border-amber-400/60 text-amber-200 text-xs font-black flex items-center justify-center gap-1.5 transition"
                  >
                    👑 Send Private Top-Screen Message
                  </button>
                  <button
                    type="button"
                    onClick={() => handleToggleEarlyPayoutPass(inspectorUser)}
                    className={`px-3 py-2 rounded-xl border text-xs font-black flex items-center justify-center gap-1.5 transition ${
                      inspectorUser.allow_early_payout_override
                        ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200 hover:bg-emerald-500/40'
                        : 'bg-amber-500/15 hover:bg-amber-500/30 border-amber-500/40 text-amber-300'
                    }`}
                  >
                    {inspectorUser.allow_early_payout_override
                      ? '⚡ Revoke Early Payout Pass'
                      : '⚡ Grant 1-Time Early Payout Pass'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBeamFlashUpgrade(inspectorUser, 'P2')}
                    className="px-3 py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/35 border border-cyan-400/50 text-cyan-200 text-xs font-black flex items-center justify-center gap-1.5 transition"
                  >
                    🎯 Beam Pillar 2 VIP Invitation
                  </button>
                  <button
                    type="button"
                    onClick={() => setMilestoneBonusUser(inspectorUser)}
                    className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-400/50 text-emerald-200 text-xs font-black flex items-center justify-center gap-1.5 transition"
                  >
                    🏆 Award Instant Milestone Bonus
                  </button>
                </div>

                {/* Prominent Suspend / Manage Access Action Buttons inside User Inspect Modal */}
                <div className="pt-2 border-t border-white/10 flex flex-col sm:flex-row gap-2">
                  <button
                    type="button"
                    onClick={() => setSuspendModalUser(inspectorUser)}
                    className="flex-1 py-2.5 px-4 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-red-600/30 transition"
                  >
                    🚫 {hasAnySuspension(inspectorUser) ? 'Manage Pillar Suspension' : 'Suspend / Manage Access'}
                  </button>
                  {hasAnySuspension(inspectorUser) && (
                    <button
                      type="button"
                      onClick={() => handleUnsuspendUser(inspectorUser)}
                      className="flex-1 py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 shadow-lg shadow-emerald-600/30 transition"
                    >
                      ✅ Lift All Suspension
                    </button>
                  )}
                </div>
              </div>

              <button
                type="button"
                onClick={() => setInspectorUser(null)}
                className="w-full min-h-[46px] py-3 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-amber-500/30 text-white text-sm font-black flex items-center justify-center gap-2 transition"
              >
                ← Close &amp; Return to User Vault
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SUSPEND USER MODAL */}
      {suspendModalUser && (
        <SuspendUserModal
          targetUser={suspendModalUser}
          apiFetch={apiFetch}
          onClose={() => setSuspendModalUser(null)}
          onSuccess={(updatedUser: any) => {
            setUsers((prev) =>
              prev.map((item) =>
                item.id === suspendModalUser.id ? { ...item, ...updatedUser } : item
              )
            )
            setInspectorUser((prev: any) =>
              prev && prev.id === suspendModalUser.id ? { ...prev, ...updatedUser } : prev
            )
            onGlobalRefresh()
          }}
        />
      )}

      {/* PRIVATE 1-ON-1 VIP TOP-SCREEN MESSAGE BEAM COMPOSER MODAL */}
      {vipBeamUser && (
        <PrivateVipBeamModal
          targetUser={vipBeamUser}
          apiFetch={apiFetch}
          onClose={() => setVipBeamUser(null)}
          onSent={() => {
            void loadUsers()
            onGlobalRefresh()
          }}
        />
      )}

      {/* INSTANT MILESTONE BONUS BOOSTER MODAL */}
      {milestoneBonusUser && (
        <MilestoneBonusModal
          targetUser={milestoneBonusUser}
          apiFetch={apiFetch}
          onClose={() => setMilestoneBonusUser(null)}
          onSuccess={(updatedBalance: number) => {
            setUsers((prev) =>
              prev.map((item) =>
                item.id === milestoneBonusUser.id
                  ? {
                      ...item,
                      affiliate_available_balance: updatedBalance,
                      affiliate_balance: updatedBalance,
                      available_balance_ghs: updatedBalance
                    }
                  : item
              )
            )
            setInspectorUser((prev: any) =>
              prev && prev.id === milestoneBonusUser.id
                ? {
                    ...prev,
                    affiliate_available_balance: updatedBalance,
                    affiliate_balance: updatedBalance,
                    available_balance_ghs: updatedBalance
                  }
                : prev
            )
            onGlobalRefresh()
          }}
        />
      )}

      {/* NEW: MULTI-COURSE GRANT / REVOKE MODAL */}
      <GrantCourseModal
        user={catalogGrantUser}
        onClose={() => setCatalogGrantUser(null)}
        onUpdated={(updatedUser: any) => {
          setUsers((prev) => prev.map((item) => (item.id === updatedUser.id ? { ...item, ...updatedUser } : item)))
        }}
      />

      {/* NEW: PER-USER ACTIVITY & MONEY LEDGER DRAWER */}
      <UserHistoryDrawer
        userId={historyDrawerUser?.id || null}
        userLabel={historyDrawerUser?.full_name || historyDrawerUser?.username || historyDrawerUser?.email}
        onClose={() => setHistoryDrawerUser(null)}
      />
    </div>
  )
}

/* ============================================================================
   MODULE 3: DIRECT PAYOUTS DESK (NO OTP BLOCK!) + PAYSTACK LEDGER + MANUAL SALE (#2, #23, #27, #28)
   ============================================================================ */
function TreasuryModule({
  apiFetch,
  onGlobalRefresh
}: {
  apiFetch: any
  onGlobalRefresh: () => void
}) {
  const [data, setData] = useState<any>({
    p2Payouts: [],
    p1Payouts: [],
    paystackLedger: []
  })
  const [products, setProducts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [customNotes, setCustomNotes] = useState<Record<string, string>>({})

  // #28 Manual Sale & 50% Commission Credit Tool state
  const [saleProductId, setSaleProductId] = useState('prod_faceless_ai')
  const [saleAffiliateCode, setSaleAffiliateCode] = useState('')
  const [saleBuyerEmail, setSaleBuyerEmail] = useState('')
  const [recordingSale, setRecordingSale] = useState(false)
  const [togglingFridayOverride, setTogglingFridayOverride] = useState(false)

  const isFridayGMT = new Date().getUTCDay() === 5
  const isForceOpenFriday = Boolean(data?.platformSettings?.force_open_friday_payouts)

  const handleToggleForceOpenFridayPayouts = async () => {
    const nextEnabled = !isForceOpenFriday
    setTogglingFridayOverride(true)
    try {
      await apiFetch('TOGGLE_FORCE_OPEN_FRIDAY_PAYOUTS', {
        enabled: nextEnabled
      })
      setData((prev: any) => ({
        ...prev,
        platformSettings: {
          ...(prev?.platformSettings || {}),
          force_open_friday_payouts: nextEnabled
        }
      }))
      toast.success(
        nextEnabled
          ? '🔓 Friday Payout Portal FORCE-OPENED globally for all affiliates today!'
          : '🔒 Global Override OFF — Payout Portal returned to strict Friday-Only (00:00–23:59 GMT) schedule!'
      )
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message || 'Failed to toggle Friday Payout Override')
    } finally {
      setTogglingFridayOverride(false)
    }
  }

  const loadTreasury = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch('FETCH_TREASURY_DATA')
      setData(res)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }, [apiFetch])

  useEffect(() => {
    void loadTreasury()
    fetch('/api/admin/products')
      .then((r) => r.json())
      .then((d) => {
        if (Array.isArray(d?.products) && d.products.length > 0) {
          setProducts(d.products)
          setSaleProductId(d.products[0].id)
        }
      })
      .catch(() => {})
  }, [loadTreasury])

  // #27 Direct Payouts Desk 1-click handler for Pillar 2
  const handleP2PayoutAction = async (
    requestId: string,
    status: 'processing' | 'paid' | 'rejected',
    rejectMode: 'refund' | 'confiscate' = 'refund'
  ) => {
    try {
      const note =
        customNotes[requestId] ||
        (status === 'processing'
          ? '⏳ Processing settlement transfer...'
          : status === 'paid'
          ? '✅ Paid & Settled by Admin Treasury'
          : rejectMode === 'confiscate'
          ? '🚫 Fraud Rejection — Funds Confiscated'
          : '❌ Declined & Refunded to Available Balance')
      await apiFetch('UPDATE_P2_PAYOUT_STATUS', {
        requestId,
        status,
        adminNote: note,
        rejectMode
      })
      toast.success(
        `Pillar 2 Payout marked as "${status.toUpperCase()}"${status === 'rejected' && rejectMode === 'confiscate' ? ' (CONFISCATED)' : ''} live!`
      )
      void loadTreasury()
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  // #23 Pillar 1 Coin Cashout handler
  const handleP1PayoutAction = async (
    payoutId: string,
    decision: 'PROCESSING' | 'APPROVED' | 'REJECTED_REFUND'
  ) => {
    try {
      await apiFetch('PROCESS_PAYOUT_DECISION', {
        payoutId,
        decision,
        adminNotes: customNotes[payoutId] || `Updated by Admin (${decision})`,
        sourceTable: 'payout_requests'
      })
      toast.success(`Pillar 1 Cashout updated (${decision})!`)
      void loadTreasury()
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  // #28 Record Manual Verified Sale & Credit 50% Commission
  const handleRecordManualSale = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!saleBuyerEmail.trim()) return
    setRecordingSale(true)
    try {
      const res = await apiFetch('RECORD_MANUAL_P2_SALE', {
        productId: saleProductId,
        affiliateCodeOrEmail: saleAffiliateCode.trim(),
        buyerEmail: saleBuyerEmail.trim()
      })
      toast.success(
        `Sale recorded! Credited GH₵ ${res.commissionGhs} to ${res.affiliateCredited} & unlocked ${res.productTitle} for ${res.buyerEmail}!`
      )
      setSaleBuyerEmail('')
      setSaleAffiliateCode('')
      void loadTreasury()
      onGlobalRefresh()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setRecordingSale(false)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            DIRECT PAYOUTS DESK & PAYSTACK TREASURY (NO OTP BLOCK)
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Instant access to all Pillar 2 & Pillar 1 payout requests, 1-click MoMo/Bank number copy, manual sale crediting, and live Paystack ledger.
          </p>
        </div>
        <button
          onClick={loadTreasury}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> Refresh Desk
        </button>
      </div>

      {/* NEW FEATURE 1: ⚡ FRIDAY PAYOUT LOCK OVERRIDE MASTER SWITCH */}
      <div
        className={`rounded-2xl p-4 sm:p-5 border transition flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
          isForceOpenFriday || isFridayGMT
            ? 'bg-gradient-to-r from-emerald-950/60 via-[#0D0D12] to-black border-emerald-500/50 shadow-lg shadow-emerald-950/30'
            : 'bg-gradient-to-r from-amber-950/40 via-[#0D0D12] to-black border-amber-500/40'
        }`}
      >
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm sm:text-base font-black text-white">
              ⚡ Friday Payout Portal Master Control
            </span>
            <span
              className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-widest border ${
                isForceOpenFriday
                  ? 'bg-emerald-500/25 border-emerald-400/60 text-emerald-200'
                  : isFridayGMT
                  ? 'bg-emerald-500/20 border-emerald-500/40 text-emerald-300'
                  : 'bg-amber-500/20 border-amber-500/40 text-amber-300'
              }`}
            >
              {isForceOpenFriday
                ? '🟢 GLOBAL OVERRIDE ACTIVE (OPEN NOW)'
                : isFridayGMT
                ? '🟢 LIVE FRIDAY GMT WINDOW OPEN'
                : '🔒 STRICT FRIDAY-ONLY LOCK ACTIVE'}
            </span>
          </div>
          <p className="text-xs text-gray-300 leading-relaxed max-w-2xl">
            {isForceOpenFriday
              ? 'Global Override is ON: All affiliates can currently submit withdrawals on any day of the week. Tap the switch on the right to lock payouts back to Friday-only (00:00–23:59 GMT).'
              : 'By default, Pillar 2 withdrawals are strictly locked Monday–Thursday & Saturday–Sunday and open automatically every Friday (00:00–23:59 GMT). You can force-open the portal globally below, or grant a 1-Time Early Payout Pass to a single user inside User Vault.'}
          </p>
        </div>

        <button
          type="button"
          disabled={togglingFridayOverride}
          onClick={handleToggleForceOpenFridayPayouts}
          className={`px-5 py-3 rounded-xl font-black text-xs uppercase tracking-wider whitespace-nowrap transition shadow-lg ${
            isForceOpenFriday
              ? 'bg-amber-500 hover:bg-amber-400 text-black shadow-amber-500/20'
              : 'bg-emerald-500 hover:bg-emerald-400 text-black shadow-emerald-500/25'
          } disabled:opacity-50`}
        >
          {togglingFridayOverride
            ? 'Updating Portal Lock...'
            : isForceOpenFriday
            ? '🔒 Close Global Override (Return to Strict Friday-Only)'
            : '🔓 Force Open Friday Payout Portal Today (Global Override)'}
        </button>
      </div>

      {/* 🚨 TREASURY & FRAUD SHIELD */}
      <TreasuryFraudShieldPanel onActionDone={() => { void loadTreasury(); onGlobalRefresh(); }} />

      {/* #28 MANUAL SALE & 50% COMMISSION CREDIT TOOL */}
      <form
        onSubmit={handleRecordManualSale}
        className="bg-[#0D0D12] border border-emerald-500/30 rounded-2xl p-4 sm:p-5 space-y-3"
      >
        <h3 className="text-sm sm:text-base font-black text-emerald-400 flex items-center gap-2">
          <ShoppingBag className="w-4 h-4" /> Manual Sale & 50% Commission Credit Tool
        </h3>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <select
            value={saleProductId}
            onChange={(e) => setSaleProductId(e.target.value)}
            className="bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
          >
            {products.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title} (GH₵ {p.price_ghs})
              </option>
            ))}
          </select>
          <input
            type="text"
            placeholder="Referring Affiliate Code or Email (e.g. HP-XXXX)"
            value={saleAffiliateCode}
            onChange={(e) => setSaleAffiliateCode(e.target.value)}
            className="bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
          />
          <input
            type="email"
            required
            placeholder="Buyer Email (Unlocks Course + P2 Pass)"
            value={saleBuyerEmail}
            onChange={(e) => setSaleBuyerEmail(e.target.value)}
            className="bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
          />
        </div>
        <button
          type="submit"
          disabled={recordingSale}
          className="w-full sm:w-auto px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-black font-black text-xs uppercase tracking-wider"
        >
          {recordingSale
            ? 'Recording Sale & Crediting...'
            : 'Record Verified Sale & Credit 50% Commission'}
        </button>
      </form>

      {/* #27 DIRECT PILLAR 2 PAYOUTS DESK (IMMEDIATE VIEW — NO OTP BLOCK!) */}
      <div className="bg-[#0D0D12] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10 flex items-center justify-between">
          <h3 className="font-black text-xs sm:text-sm uppercase tracking-wider text-emerald-400">
            Pillar 2 Affiliate Payout Requests ({data.p2Payouts?.length || 0})
          </h3>
        </div>
        <div className="p-4 space-y-3">
          {loading ? (
            <div className="p-8 text-center text-gray-500 text-xs">Loading Payout Requests...</div>
          ) : (data.p2Payouts || []).length === 0 ? (
            <div className="p-8 text-center text-gray-500 text-xs">
              No Pillar 2 payout requests found.
            </div>
          ) : (
            (data.p2Payouts || []).map((req: any) => (
              <div
                key={req.id}
                className="p-4 rounded-2xl bg-black/60 border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-base font-black font-mono text-emerald-400">
                      GH₵ {Number(req.amount_ghs || 0).toFixed(2)}
                    </span>
                    <span className="text-xs font-bold text-white">
                      {req.affiliate_name || 'Affiliate'} ({req.affiliate_email})
                    </span>
                    <span
                      className={`px-2 py-0.5 rounded text-[10px] font-black uppercase ${
                        req.status === 'paid'
                          ? 'bg-emerald-500/20 text-emerald-300'
                          : req.status === 'processing'
                          ? 'bg-cyan-500/20 text-cyan-300'
                          : req.status === 'rejected'
                          ? 'bg-red-500/20 text-red-300'
                          : 'bg-amber-500/20 text-amber-300'
                      }`}
                    >
                      {req.status || 'pending'}
                    </span>
                    {req.flagged_fraud && (
                      <span className="px-2 py-0.5 rounded bg-rose-600 text-white text-[10px] font-black uppercase animate-pulse">
                        🚨 FRAUD FLAG{req.flag_reason ? `: ${req.flag_reason}` : ''}
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-gray-300 font-mono">
                    <span>
                      {req.payout_method} • {req.bank_or_network || ''} •{' '}
                      <strong className="text-white">{req.account_number}</strong> (
                      {req.account_name})
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(String(req.account_number || ''))
                        toast.success(`Copied ${req.account_number} to clipboard!`)
                      }}
                      className="px-2 py-0.5 rounded bg-white/10 hover:bg-white/20 text-amber-300 text-[10px] font-bold flex items-center gap-1"
                    >
                      <Copy className="w-3 h-3" /> Copy MoMo/Bank Number
                    </button>
                  </div>
                  <div className="text-[10px] text-gray-500 font-mono">
                    Requested: {req.created_at ? new Date(req.created_at).toLocaleString() : '—'}
                  </div>
                </div>

                <div className="flex flex-col sm:flex-row flex-wrap items-stretch sm:items-center gap-2">
                  <input
                    type="text"
                    placeholder="Custom Admin Note..."
                    value={customNotes[req.id] || ''}
                    onChange={(e) =>
                      setCustomNotes((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    className="bg-black border border-white/15 rounded-xl px-3 py-2 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => handleP2PayoutAction(req.id, 'processing')}
                    className="px-3 py-2 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 text-[11px] font-black whitespace-nowrap"
                  >
                    ⏳ Set to &quot;Processing...&quot;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleP2PayoutAction(req.id, 'paid')}
                    className="px-3 py-2 rounded-xl bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-300 text-[11px] font-black whitespace-nowrap"
                  >
                    ✅ Mark as &quot;Paid & Settled&quot;
                  </button>
                  <button
                    type="button"
                    onClick={() => handleP2PayoutAction(req.id, 'rejected', 'refund')}
                    className="px-3 py-2 rounded-xl bg-red-500/15 hover:bg-red-500/30 border border-red-500/40 text-red-300 text-[11px] font-black whitespace-nowrap"
                  >
                    ❌ Reject & Refund Balance
                  </button>
                  <button
                    type="button"
                    onClick={() => handleP2PayoutAction(req.id, 'rejected', 'confiscate')}
                    className="px-3 py-2 rounded-xl bg-rose-700/80 hover:bg-rose-600 border border-rose-400/60 text-white text-[11px] font-black whitespace-nowrap"
                  >
                    🚫 Reject &amp; Confiscate (Fraud)
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* #23 PILLAR 1 COIN CASHOUT DESK */}
      <div className="bg-[#0D0D12] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10">
          <h3 className="font-black text-xs sm:text-sm uppercase tracking-wider text-amber-400">
            Pillar 1 Coin-to-Cash Withdrawal Desk ({data.p1Payouts?.length || 0})
          </h3>
        </div>
        <div className="p-4 space-y-3">
          {(data.p1Payouts || []).length === 0 ? (
            <div className="p-6 text-center text-gray-500 text-xs">
              No Pillar 1 Coin cashout requests in queue.
            </div>
          ) : (
            (data.p1Payouts || []).map((p: any) => (
              <div
                key={p.id}
                className="p-3.5 rounded-xl bg-black/60 border border-white/10 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div>
                  <div className="font-mono font-black text-amber-400 text-sm">
                    GH₵ {Number(p.amount_ghs || p.amount || 0).toFixed(2)} • Status:{' '}
                    <span className="uppercase text-white">{p.status || 'pending'}</span>
                  </div>
                  <div className="text-xs text-gray-400 font-mono">
                    {p.payout_method || p.network || 'MoMo/Bank'} •{' '}
                    {p.account_number || p.phone_number || 'N/A'} ({p.account_name || 'User'})
                  </div>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => handleP1PayoutAction(p.id, 'PROCESSING')}
                    className="px-2.5 py-1.5 rounded-lg bg-cyan-500/20 text-cyan-300 text-[11px] font-bold"
                  >
                    ⏳ Processing
                  </button>
                  <button
                    type="button"
                    onClick={() => handleP1PayoutAction(p.id, 'APPROVED')}
                    className="px-2.5 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 text-[11px] font-bold"
                  >
                    ✅ Mark Paid
                  </button>
                  <button
                    type="button"
                    onClick={() => handleP1PayoutAction(p.id, 'REJECTED_REFUND')}
                    className="px-2.5 py-1.5 rounded-lg bg-red-500/20 text-red-300 text-[11px] font-bold"
                  >
                    ❌ Reject & Refund
                  </button>
                </div>
              </div>
            ))
          )}
        </div>
      </div>

      {/* #2 LIVE PAYSTACK TRANSACTION LEDGER */}
      <div className="bg-[#0D0D12] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10">
          <h3 className="font-black text-xs sm:text-sm uppercase tracking-wider text-cyan-400">
            Live Verified Paystack Transaction Ledger ({data.paystackLedger?.length || 0})
          </h3>
        </div>
        <div className="overflow-x-auto max-h-96">
          <table className="w-full text-left border-collapse min-w-[640px] text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase text-gray-500 bg-black/40">
                <th className="p-3">Pillar</th>
                <th className="p-3">Type</th>
                <th className="p-3">Buyer Email</th>
                <th className="p-3">Amount</th>
                <th className="p-3">Paystack Reference</th>
                <th className="p-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {(data.paystackLedger || []).map((row: any) => (
                <tr key={row.id} className="hover:bg-white/[0.02]">
                  <td className="p-3 font-bold text-white">{row.pillar}</td>
                  <td className="p-3 text-gray-300">{row.type}</td>
                  <td className="p-3 font-mono text-amber-300">{row.email}</td>
                  <td className="p-3 font-mono font-black text-emerald-400">
                    GH₵ {Number(row.amount_ghs || 0).toFixed(2)}
                  </td>
                  <td className="p-3 font-mono text-gray-400">{row.reference}</td>
                  <td className="p-3 font-mono text-gray-500">
                    {row.created_at ? new Date(row.created_at).toLocaleString() : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   MODULE 4: PHASE 4 LIVE RADAR SURVEILLANCE (REAL-TIME STREAMS + GHOST WATCH)
   ============================================================================ */
function LiveRadarModule({ apiFetch }: { apiFetch: any }) {
  const [streams, setStreams] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [nowMs, setNowMs] = useState<number>(Date.now())
  const [ghostWatchSession, setGhostWatchSession] = useState<{
    roomName: string
    hostUsername: string
    token: string
    wsUrl: string
  } | null>(null)
  const videoContainerRef = useRef<HTMLDivElement | null>(null)
  const livekitRoomRef = useRef<Room | null>(null)
  const supabase = createClient()

  useAdminModalBackGuard(Boolean(ghostWatchSession), () => setGhostWatchSession(null))

  const loadStreams = useCallback(async () => {
    try {
      const res = await apiFetch('FETCH_ACTIVE_STREAMS')
      setStreams(res.streams || [])
    } catch (err: any) {
      console.error('Live radar error:', err)
    } finally {
      setLoading(false)
    }
  }, [apiFetch])

  useEffect(() => {
    void loadStreams()
    const clockInterval = setInterval(() => setNowMs(Date.now()), 1000)
    const pollInterval = setInterval(() => void loadStreams(), 5000)

    let channel: any = null
    try {
      const channelName = 'admin_live_radar_realtime_' + Math.random().toString(36).substring(2, 9)
      channel = supabase
        .channel(channelName)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'active_live_streams' },
          () => void loadStreams()
        )
        .subscribe()
    } catch (err) {
      console.warn('Realtime fallback to polling:', err)
    }

    return () => {
      clearInterval(clockInterval)
      clearInterval(pollInterval)
      if (channel) supabase.removeChannel(channel)
    }
  }, [loadStreams, supabase])

  useEffect(() => {
    if (!ghostWatchSession) {
      if (livekitRoomRef.current) {
        livekitRoomRef.current.disconnect()
        livekitRoomRef.current = null
      }
      return
    }

    const room = new Room({ adaptiveStream: true, dynacast: true })
    livekitRoomRef.current = room

    const attachTrack = (track: Track) => {
      if (!videoContainerRef.current) return
      if (track.kind === Track.Kind.Video || track.kind === Track.Kind.Audio) {
        const element = track.attach()
        if (track.kind === Track.Kind.Video) {
          element.className = 'w-full h-full object-contain rounded-xl bg-black'
          videoContainerRef.current.innerHTML = ''
          videoContainerRef.current.appendChild(element)
        } else {
          videoContainerRef.current.appendChild(element)
        }
      }
    }

    room.on(RoomEvent.TrackSubscribed, (track) => attachTrack(track))

    room
      .connect(ghostWatchSession.wsUrl, ghostWatchSession.token)
      .then(() => {
        room.remoteParticipants.forEach((participant) => {
          participant.trackPublications.forEach((pub) => {
            if (pub.track) attachTrack(pub.track)
          })
        })
      })
      .catch((err) => toast.error(`Ghost Watch error: ${err.message}`))

    return () => {
      room.disconnect()
      livekitRoomRef.current = null
    }
  }, [ghostWatchSession])

  const formatDuration = (startedAt?: string) => {
    if (!startedAt) return '00:00'
    const diffSec = Math.max(0, Math.floor((nowMs - new Date(startedAt).getTime()) / 1000))
    const hrs = Math.floor(diffSec / 3600)
    const mins = Math.floor((diffSec % 3600) / 60)
    const secs = diffSec % 60
    const pad = (n: number) => String(n).padStart(2, '0')
    return hrs > 0 ? `${pad(hrs)}:${pad(mins)}:${pad(secs)}` : `${pad(mins)}:${pad(secs)}`
  }

  const handleGhostWatch = async (stream: any) => {
    try {
      const res = await apiFetch('GHOST_WATCH_TOKEN', { roomName: stream.room_name })
      if (!res?.token || !res?.wsUrl) throw new Error('LiveKit credentials missing')
      setGhostWatchSession({
        roomName: stream.room_name,
        hostUsername: stream.host_username || 'Host',
        token: res.token,
        wsUrl: res.wsUrl
      })
      toast.success(`Joined @${stream.host_username}'s stream as an invisible Ghost Observer!`)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleBeamWarning = async (stream: any) => {
    const warning = prompt(
      `⚠️ Enter warning message to beam across @${stream.host_username}'s live screen:`,
      '⚠️ ADMIN WARNING: Please adhere to HorPal Live Community Guidelines or your stream will be terminated.'
    )
    if (!warning) return
    try {
      await apiFetch('BEAM_STREAMER_WARNING', {
        streamId: stream.id,
        roomName: stream.room_name,
        hostUserId: stream.host_user_id,
        message: warning
      })
      toast.success(`Warning beamed directly across @${stream.host_username}'s screen!`)
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleForceTerminate = async (stream: any) => {
    if (
      !confirm(
        `🛑 FORCE TERMINATE STREAM: Immediately shut down @${stream.host_username}'s camera/broadcast and close the room for all viewers?`
      )
    )
      return
    try {
      await apiFetch('FORCE_TERMINATE_STREAM', {
        streamId: stream.id,
        roomName: stream.room_name,
        hostUserId: stream.host_user_id,
        reason: 'Terminated by Supreme Administrator'
      })
      toast.success(`@${stream.host_username}'s live broadcast has been terminated!`)
      void loadStreams()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2.5">
            <Radio className="w-6 h-6 text-red-500 animate-pulse" />
            LIVE RADAR SURVEILLANCE
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Real-time detection of every active broadcast from any phone or device in Pillar 1 LiveArena.
          </p>
        </div>
        <button
          onClick={loadStreams}
          className="px-4 py-2.5 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-2 self-start"
        >
          <RefreshCw className="w-4 h-4 text-amber-400" /> Scan Radar Now
        </button>
      </div>

      {loading ? (
        <div className="p-12 text-center text-gray-500 bg-[#0D0D12] border border-white/10 rounded-2xl">
          Scanning LiveKit & Supabase frequencies...
        </div>
      ) : streams.length === 0 ? (
        <div className="bg-[#0D0D12] border border-white/10 rounded-2xl p-12 text-center">
          <Radio className="w-12 h-12 text-gray-600 mx-auto mb-3" />
          <h3 className="font-bold text-gray-300">No Active Live Broadcasts Right Now</h3>
          <p className="text-xs text-gray-500 mt-1">
            The exact moment any user goes live on any device in Pillar 1, their stream card will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {streams.map((s) => (
            <div
              key={s.id || s.room_name}
              className="bg-[#0D0D12] border-2 border-red-500/40 rounded-2xl p-5 flex flex-col justify-between gap-4 shadow-[0_0_35px_rgba(239,68,68,0.12)]"
            >
              <div className="space-y-3">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <img
                      src={
                        s.host_avatar ||
                        `https://ui-avatars.com/api/?name=${encodeURIComponent(
                          s.host_username || 'Host'
                        )}&background=random`
                      }
                      className="w-12 h-12 rounded-2xl object-cover border-2 border-red-500 shrink-0"
                      alt=""
                    />
                    <div className="min-w-0">
                      <div className="font-black text-white text-sm sm:text-base truncate">
                        {s.stream_title || `${s.host_username}'s Live Stream`}
                      </div>
                      <div className="text-xs text-amber-400 font-mono truncate">
                        @{s.host_username} • {s.host_email || 'Verified Host'}
                      </div>
                      <div className="text-[11px] text-gray-500 font-mono truncate">
                        Room: {s.room_name}
                      </div>
                    </div>
                  </div>

                  <span className="px-2.5 py-1 rounded-full bg-red-600 text-white text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 animate-pulse shrink-0">
                    <span className="w-1.5 h-1.5 rounded-full bg-white" />
                    LIVE • {formatDuration(s.started_at)}
                  </span>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-2 border-t border-white/10 text-xs">
                  <div className="bg-black/50 rounded-xl px-3 py-2 border border-white/5">
                    <span className="text-gray-400 block text-[10px] uppercase font-bold">
                      Active Viewers
                    </span>
                    <span className="text-white font-black font-mono text-sm">
                      👁️ {s.viewer_count ?? 1} Watching
                    </span>
                  </div>
                  <div className="bg-black/50 rounded-xl px-3 py-2 border border-white/5">
                    <span className="text-gray-400 block text-[10px] uppercase font-bold">
                      Coins Earned
                    </span>
                    <span className="text-amber-400 font-black font-mono text-sm">
                      🪙 {(s.coins_earned ?? 0).toLocaleString()}
                    </span>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => handleGhostWatch(s)}
                  className="py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 font-black text-xs transition flex items-center justify-center gap-1.5"
                >
                  👁️ Ghost Watch Stream
                </button>
                <button
                  type="button"
                  onClick={() => handleBeamWarning(s)}
                  className="py-2.5 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 font-black text-xs transition flex items-center justify-center gap-1.5"
                >
                  ⚠️ Beam Streamer Warning
                </button>
                <button
                  type="button"
                  onClick={() => handleForceTerminate(s)}
                  className="py-2.5 px-3 rounded-xl bg-red-600 hover:bg-red-500 text-white font-black text-xs transition flex items-center justify-center gap-1.5 shadow-lg shadow-red-600/30"
                >
                  🛑 Force Terminate Stream
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {ghostWatchSession && (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-2xl">
            <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
              <button
                type="button"
                onClick={() => setGhostWatchSession(null)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
              >
                ← Back to Users
              </button>
              <span className="text-[11px] font-black uppercase tracking-widest text-cyan-300">
                👁️ Ghost Observer
              </span>
              <button
                type="button"
                onClick={() => setGhostWatchSession(null)}
                className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>
            <div className="overflow-y-auto flex-1 p-4 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="px-2.5 py-1 rounded-full bg-cyan-500/20 border border-cyan-500/40 text-cyan-300 text-[10px] font-black uppercase">
                  👁️ Ghost Observer Mode (Invisible to Host &amp; Viewers)
                </span>
                <span className="text-sm font-black text-white">
                  @{ghostWatchSession.hostUsername}
                </span>
              </div>
              <div
                ref={videoContainerRef}
                className="w-full aspect-video bg-black rounded-xl border border-white/10 flex flex-col items-center justify-center text-gray-400 text-xs p-4"
              >
                <Video className="w-10 h-10 text-cyan-400 animate-pulse mb-2" />
                <span>
                  Connecting invisible LiveKit observer feed for {ghostWatchSession.roomName}...
                </span>
              </div>
              <button
                type="button"
                onClick={() => setGhostWatchSession(null)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-1.5"
              >
                ← Close &amp; Return to User Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ============================================================================
   MODULE 5: PHASE 5 GROUP CHAT LOCKING & MANAGEMENT + #25 OFFICIAL GROUP CREATOR
   ============================================================================ */
function GroupCommandModule({ apiFetch }: { apiFetch: any }) {
  const [groups, setGroups] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [inspectGroup, setInspectGroup] = useState<any | null>(null)
  const [inspectMessages, setInspectMessages] = useState<any[]>([])
  const [loadingMessages, setLoadingMessages] = useState(false)

  useAdminModalBackGuard(Boolean(inspectGroup), () => setInspectGroup(null))

  // #25 Admin Official Group Creator state
  const [officialName, setOfficialName] = useState('')
  const [officialDesc, setOfficialDesc] = useState('')
  const [creatingGroup, setCreatingGroup] = useState(false)

  const loadGroups = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch('FETCH_GROUPS')
      setGroups(res.groups || [])
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }, [apiFetch])

  useEffect(() => {
    void loadGroups()
  }, [loadGroups])

  const handleCreateOfficialGroup = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!officialName.trim()) return
    setCreatingGroup(true)
    try {
      await apiFetch('CREATE_OFFICIAL_GROUP', {
        name: officialName.trim(),
        description: officialDesc.trim()
      })
      toast.success(`👑 Official Group "${officialName}" created!`)
      setOfficialName('')
      setOfficialDesc('')
      void loadGroups()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setCreatingGroup(false)
    }
  }

  const handleToggleLock = async (g: any) => {
    const nextLock = !g.is_locked
    try {
      await apiFetch('TOGGLE_GROUP_LOCK', {
        groupId: g.id,
        isLocked: nextLock,
        lockedReason: nextLock
          ? '🔒 This group chat has been locked by the Administrator. Only Admins can post right now.'
          : null
      })
      setGroups((prev) =>
        prev.map((item) => (item.id === g.id ? { ...item, is_locked: nextLock } : item))
      )
      toast.success(
        nextLock
          ? `🔒 "${g.name || g.title}" is now LOCKED in Pillar 1 Global Chat!`
          : `🔓 "${g.name || g.title}" is now UNLOCKED!`
      )
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleDeleteGroup = async (g: any) => {
    if (!confirm(`🗑️ Delete group "${g.name || g.title}" and all its messages permanently?`))
      return
    try {
      await apiFetch('DELETE_GROUP', { groupId: g.id })
      setGroups((prev) => prev.filter((item) => item.id !== g.id))
      toast.success('Group deleted permanently.')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleClearGroupMessages = async (g: any) => {
    if (!confirm(`🧹 Clear ALL messages inside "${g.name || g.title}"?`)) return
    try {
      await apiFetch('CLEAR_GROUP_MESSAGES', { groupId: g.id })
      toast.success(`All messages cleared in "${g.name || g.title}"!`)
      if (inspectGroup?.id === g.id) setInspectMessages([])
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleInspectGroup = async (g: any) => {
    setInspectGroup(g)
    setLoadingMessages(true)
    try {
      const res = await apiFetch('INSPECT_GROUP_MESSAGES', { groupId: g.id })
      setInspectMessages(res.messages || [])
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoadingMessages(false)
    }
  }

  const handleDeleteSingleMessage = async (msgId: string) => {
    try {
      await apiFetch('DELETE_SINGLE_GROUP_MESSAGE', { messageId: msgId })
      setInspectMessages((prev) => prev.filter((m) => m.id !== msgId))
      toast.success('Message deleted.')
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white">GROUP CHAT COMMAND</h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Create official groups, lock/unlock group chats in real time, inspect messages, clear history, or delete groups.
          </p>
        </div>
        <button
          onClick={loadGroups}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> Refresh
        </button>
      </div>

      {/* #25 ADMIN OFFICIAL GROUP CREATOR */}
      <form
        onSubmit={handleCreateOfficialGroup}
        className="bg-[#0D0D12] border border-amber-500/30 rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
      >
        <input
          type="text"
          required
          placeholder="👑 Official Group Name (e.g. HorPal VIP Announcements)"
          value={officialName}
          onChange={(e) => setOfficialName(e.target.value)}
          className="flex-1 bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
        />
        <input
          type="text"
          placeholder="Group description..."
          value={officialDesc}
          onChange={(e) => setOfficialDesc(e.target.value)}
          className="flex-1 bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
        />
        <button
          type="submit"
          disabled={creatingGroup}
          className="px-5 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-black font-black text-xs uppercase whitespace-nowrap"
        >
          {creatingGroup ? 'Creating...' : '+ Create 👑 OFFICIAL Group'}
        </button>
      </form>

      {loading ? (
        <div className="p-12 text-center text-gray-500">Loading Groups...</div>
      ) : groups.length === 0 ? (
        <div className="bg-[#0D0D12] border border-white/10 rounded-2xl p-12 text-center text-gray-500">
          No community groups found.
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {groups.map((g) => {
            const isLocked = Boolean(g.is_locked)
            return (
              <div
                key={g.id}
                className={`bg-[#0D0D12] border rounded-2xl p-5 flex flex-col justify-between gap-4 transition ${
                  isLocked ? 'border-red-500/60 bg-red-950/10' : 'border-white/10'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-1.5">
                    <div className="flex items-center gap-2 min-w-0">
                      <h4 className="font-black text-white text-base truncate">
                        {g.name || g.title || 'Unnamed Group'}
                      </h4>
                      {g.is_official && (
                        <span className="px-2 py-0.5 rounded bg-amber-500/20 text-amber-300 border border-amber-500/40 text-[10px] font-black shrink-0">
                          👑 OFFICIAL
                        </span>
                      )}
                    </div>
                    {isLocked ? (
                      <span className="px-2.5 py-0.5 rounded-full bg-red-600 text-white text-[10px] font-black uppercase tracking-wider shrink-0">
                        LOCKED
                      </span>
                    ) : (
                      <span className="px-2.5 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30 text-[10px] font-black uppercase shrink-0">
                        OPEN
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-gray-400 line-clamp-2 mb-2">
                    {g.description || 'Pillar 1 Global Chat Community Group'}
                  </p>
                  <div className="text-[11px] font-mono text-amber-400">
                    Creator: @{g.creator_username || 'Admin'}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2 pt-3 border-t border-white/10">
                  <button
                    type="button"
                    onClick={() => handleToggleLock(g)}
                    className={`py-2.5 px-3 rounded-xl font-black text-xs transition flex items-center justify-center gap-1.5 ${
                      isLocked
                        ? 'bg-emerald-600 hover:bg-emerald-500 text-white'
                        : 'bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300'
                    }`}
                  >
                    {isLocked ? '🔓 Unlock Chat' : '🔒 Lock Chat'}
                  </button>

                  <button
                    type="button"
                    onClick={() => handleInspectGroup(g)}
                    className="py-2.5 px-3 rounded-xl bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 font-black text-xs transition flex items-center justify-center gap-1.5"
                  >
                    👁️ Inspect Group Messages
                  </button>

                  <button
                    type="button"
                    onClick={() => handleClearGroupMessages(g)}
                    className="py-2.5 px-3 rounded-xl bg-purple-500/15 hover:bg-purple-500/30 border border-purple-500/40 text-purple-300 font-black text-xs transition flex items-center justify-center gap-1.5"
                  >
                    🧹 Clear All Group Messages
                  </button>

                  <button
                    type="button"
                    onClick={() => handleDeleteGroup(g)}
                    className="py-2.5 px-3 rounded-xl bg-red-500/15 hover:bg-red-500/30 border border-red-500/40 text-red-300 font-black text-xs transition flex items-center justify-center gap-1.5"
                  >
                    🗑️ Delete Group
                  </button>
                </div>
              </div>
            )
          })}
        </div>
      )}

      {inspectGroup && (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-2xl">
            <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
              <button
                type="button"
                onClick={() => setInspectGroup(null)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
              >
                ← Back to Users
              </button>
              <span className="text-[11px] font-black uppercase tracking-widest text-cyan-300">
                👁️ Group Inspector
              </span>
              <button
                type="button"
                onClick={() => setInspectGroup(null)}
                className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <div className="overflow-y-auto flex-1 p-4 space-y-3">
              <div>
                <h3 className="font-black text-white text-base">
                  👁️ Inspecting: {inspectGroup.name || inspectGroup.title}
                </h3>
                <p className="text-xs text-gray-400">
                  Showing latest {inspectMessages.length} messages in this group
                </p>
              </div>

              <div className="space-y-2.5">
                {loadingMessages ? (
                  <div className="p-8 text-center text-gray-500 text-xs">
                    Loading group messages...
                  </div>
                ) : inspectMessages.length === 0 ? (
                  <div className="p-8 text-center text-gray-500 text-xs">
                    No messages found in this group.
                  </div>
                ) : (
                  inspectMessages.map((m) => (
                    <div
                      key={m.id}
                      className="p-3 rounded-xl bg-black/60 border border-white/10 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 text-xs">
                          <span className="font-bold text-amber-400">
                            {m.sender_username || m.sender_name || 'Member'}
                          </span>
                          <span className="text-[10px] text-gray-500 font-mono">
                            {m.created_at ? new Date(m.created_at).toLocaleString() : ''}
                          </span>
                        </div>
                        <p className="text-xs text-gray-200 mt-1 break-words">
                          {m.content || m.text || '[Media / Voice Attachment]'}
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDeleteSingleMessage(m.id)}
                        className="p-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 text-red-400 shrink-0"
                        title="Delete message"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))
                )}
              </div>

              <button
                type="button"
                onClick={() => setInspectGroup(null)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-1.5"
              >
                ← Close &amp; Return to User Vault
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}

/* ============================================================================
   MODULE 6: PHASE 6 WHITELIST / MARKETPLACE PRODUCTS (ALL 9 PRODUCTS + LIVE SYNC)
   ============================================================================ */
function WhitelistModule({ apiFetch }: { apiFetch: any }) {
  const [products, setProducts] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [publishing, setPublishing] = useState(false)
  const [editingProduct, setEditingProduct] = useState<any | null>(null)

  useAdminModalBackGuard(Boolean(editingProduct), () => setEditingProduct(null))

  const [newProd, setNewProd] = useState({
    title: '',
    price_ghs: '150',
    commission_percent: '50',
    creator_name: 'Gerald',
    category: 'Digital Mastery',
    description: '',
    cover_image_url:
      'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=900&auto=format&fit=crop&q=80',
    drive_delivery_url: ''
  })

  const notifyLocalProductsUpdated = () => {
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('earnmega:products-updated'))
    }
  }

  const loadProducts = useCallback(async () => {
    setLoading(true)
    try {
      const res = await authFetch('/api/admin/products?includeInactive=true', {
        cache: 'no-store'
      })
      const data = await res.json()
      setProducts(data.products || [])
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadProducts()
  }, [loadProducts])

  const handleCreateProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!newProd.title.trim() || !newProd.drive_delivery_url.trim()) {
      toast.error('Please enter both a Product Title and a Google Drive Delivery URL.')
      return
    }
    const createPreview = getCanonicalProductPricing({
      price_ghs: newProd.price_ghs,
      commission_percent: newProd.commission_percent
    })
    if (!createPreview.isValid) {
      toast.error('Please enter a valid price (GH₵ 1.00 or higher).')
      return
    }
    setPublishing(true)
    try {
      const res = await authFetch('/api/admin/products', {
        method: 'POST',
        body: JSON.stringify({
          title: newProd.title.trim(),
          price_ghs: createPreview.basePriceGhs,
          commission_rate: createPreview.commissionRate,
          commission_percent: createPreview.commissionPercent,
          creator_name: newProd.creator_name.trim() || 'Gerald',
          category: newProd.category.trim() || 'Digital Mastery',
          description:
            newProd.description.trim() ||
            'Comprehensive digital mastery program with instant Google Drive Vault delivery.',
          cover_image_url:
            newProd.cover_image_url.trim() ||
            'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=900&auto=format&fit=crop&q=80',
          drive_delivery_url: newProd.drive_delivery_url.trim()
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to publish product')
      toast.success(
        `Product published at ${createPreview.formattedPriceGhs} (${createPreview.commissionPercent}% commission)!`
      )
      setNewProd({
        title: '',
        price_ghs: '150',
        commission_percent: '50',
        creator_name: 'Gerald',
        category: 'Digital Mastery',
        description: '',
        cover_image_url:
          'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=900&auto=format&fit=crop&q=80',
        drive_delivery_url: ''
      })
      notifyLocalProductsUpdated()
      await loadProducts()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setPublishing(false)
    }
  }

  const handleToggleActive = async (prod: any) => {
    try {
      const res = await authFetch('/api/admin/products', {
        method: 'PATCH',
        body: JSON.stringify({ id: prod.id, is_active: !prod.is_active })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Update failed')
      toast.success(prod.is_active ? 'Product paused/unpublished.' : 'Product activated live!')
      notifyLocalProductsUpdated()
      await loadProducts()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleSaveEditProduct = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingProduct) return
    const editPreview = getCanonicalProductPricing({
      price_ghs: editingProduct.price_ghs,
      commission_percent: editingProduct.commission_percent,
      commission_rate: editingProduct.commission_rate
    })
    if (!editPreview.isValid) {
      toast.error('Please enter a valid price (GH₵ 1.00 or higher).')
      return
    }
    try {
      const res = await authFetch('/api/admin/products', {
        method: 'PATCH',
        body: JSON.stringify({
          id: editingProduct.id,
          title: editingProduct.title,
          price_ghs: editPreview.basePriceGhs,
          commission_rate: editPreview.commissionRate,
          commission_percent: editPreview.commissionPercent,
          creator_name: editingProduct.creator_name,
          category: editingProduct.category,
          description: editingProduct.description,
          cover_image_url: editingProduct.cover_image_url,
          drive_delivery_url: editingProduct.drive_delivery_url
        })
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Failed to update product')
      toast.success(
        `Updated live to ${editPreview.formattedPriceGhs} (${editPreview.commissionPercent}% → ${editPreview.formattedCommissionGhs})!`
      )
      setEditingProduct(null)
      notifyLocalProductsUpdated()
      await loadProducts()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleDeleteProduct = async (id: string, title: string) => {
    if (!confirm(`🗑️ Permanently delete "${title}" from Pillar 2 Marketplace?`)) return
    try {
      const res = await authFetch(`/api/admin/products?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
      })
      const data = await res.json()
      if (!res.ok) throw new Error(data.error || 'Delete failed')
      toast.success(`"${title}" removed from Marketplace.`)
      notifyLocalProductsUpdated()
      await loadProducts()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const newProdPricing = getCanonicalProductPricing({
    price_ghs: newProd.price_ghs,
    commission_percent: newProd.commission_percent
  })

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-xl sm:text-2xl font-black text-white">
          PILLAR 2 MARKETPLACE WHITELIST ({products.length} PRODUCTS)
        </h2>
        <p className="text-gray-400 text-xs sm:text-sm">
          Single canonical pricing source (`public.pillar2_products.price_ghs`). Updates immediately revalidate the Marketplace, Sales Page, Copy Link preview, and server-locked Paystack checkout.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <form
          onSubmit={handleCreateProduct}
          className="bg-[#0D0D12] border border-amber-500/30 rounded-2xl p-4 sm:p-5 space-y-3.5 h-fit"
        >
          <h3 className="font-black text-sm uppercase tracking-wider text-amber-400 flex items-center gap-2">
            <Plus className="w-4 h-4" /> Publish New Pillar 2 Product
          </h3>

          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
              Product Title *
            </label>
            <input
              type="text"
              required
              placeholder="e.g. AI Automation Agency Masterclass"
              value={newProd.title}
              onChange={(e) => setNewProd({ ...newProd, title: e.target.value })}
              className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                Base Price (GH₵) *{' '}
                <span className="text-emerald-300 font-mono">
                  ≈ ${(Number(newProd.price_ghs || 0) * FALLBACK_RATES_FROM_GHS.USD).toFixed(2)} USD
                </span>
              </label>
              <input
                type="number"
                step="0.01"
                min="1"
                required
                value={newProd.price_ghs}
                onChange={(e) => setNewProd({ ...newProd, price_ghs: e.target.value })}
                className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
              />
            </div>
            <div>
              <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                Commission (%)
              </label>
              <input
                type="number"
                step="1"
                min="0"
                max="100"
                value={newProd.commission_percent}
                onChange={(e) => setNewProd({ ...newProd, commission_percent: e.target.value })}
                className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-emerald-300 font-mono"
              />
            </div>
          </div>

          {/* Live Canonical Pricing Preview (Create Form) */}
          <div className="rounded-xl bg-emerald-950/30 border border-emerald-500/30 p-3 grid grid-cols-2 gap-2 text-[10px]">
            <div>
              <span className="text-gray-400 uppercase block">Marketplace Price</span>
              <span className="text-white font-mono font-black text-xs">{newProdPricing.formattedPriceGhs}</span>
            </div>
            <div>
              <span className="text-gray-400 uppercase block">Sales Page Price</span>
              <span className="text-white font-mono font-black text-xs">{newProdPricing.formattedPriceGhs}</span>
            </div>
            <div>
              <span className="text-gray-400 uppercase block">Paystack Charge</span>
              <span className="text-cyan-300 font-mono font-bold">{newProdPricing.formattedPriceGhs} ({newProdPricing.amountPesewas}p)</span>
            </div>
            <div>
              <span className="text-gray-400 uppercase block">Affiliate ({newProdPricing.commissionPercent}%)</span>
              <span className="text-emerald-400 font-mono font-black">{newProdPricing.formattedCommissionGhs}</span>
            </div>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
              Creator Name
            </label>
            <input
              type="text"
              list="creator-presets"
              placeholder="Gerald or Moses"
              value={newProd.creator_name}
              onChange={(e) => setNewProd({ ...newProd, creator_name: e.target.value })}
              className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
            <datalist id="creator-presets">
              <option value="Gerald" />
              <option value="Moses" />
            </datalist>
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
              Category
            </label>
            <input
              type="text"
              placeholder="e.g. Digital Mastery, AI & Automation"
              value={newProd.category}
              onChange={(e) => setNewProd({ ...newProd, category: e.target.value })}
              className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
              Short Description
            </label>
            <textarea
              rows={2}
              placeholder="High-converting summary..."
              value={newProd.description}
              onChange={(e) => setNewProd({ ...newProd, description: e.target.value })}
              className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white resize-none"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
              Cover Image URL
            </label>
            <input
              type="url"
              value={newProd.cover_image_url}
              onChange={(e) => setNewProd({ ...newProd, cover_image_url: e.target.value })}
              className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
          </div>

          <div>
            <label className="block text-[10px] uppercase font-bold text-emerald-400 mb-1">
              Google Drive Delivery URL *
            </label>
            <input
              type="url"
              required
              placeholder="https://drive.google.com/drive/folders/..."
              value={newProd.drive_delivery_url}
              onChange={(e) => setNewProd({ ...newProd, drive_delivery_url: e.target.value })}
              className="w-full bg-black border border-emerald-500/30 rounded-xl px-3.5 py-2.5 text-xs text-white"
            />
          </div>

          <button
            type="submit"
            disabled={publishing}
            className="w-full py-3 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 text-black font-black text-xs uppercase tracking-wider min-h-[44px] shadow-lg shadow-amber-500/20"
          >
            {publishing
              ? 'Publishing to Pillar 2...'
              : `+ Publish Product (${newProdPricing.formattedPriceGhs})`}
          </button>
        </form>

        <div className="lg:col-span-2 bg-[#0D0D12] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="font-black text-sm uppercase tracking-wider text-amber-400">
              Active Products ({products.length})
            </h3>
            <button
              type="button"
              onClick={loadProducts}
              className="text-xs text-gray-400 hover:text-white flex items-center gap-1"
            >
              <RefreshCw className="w-3.5 h-3.5" /> Sync List
            </button>
          </div>

          {loading ? (
            <div className="p-8 text-center text-gray-500 text-xs">Loading Marketplace Vault...</div>
          ) : products.length === 0 ? (
            <div className="p-8 text-center text-gray-500 text-xs">No products found.</div>
          ) : (
            <div className="space-y-3">
              {products.map((p) => {
                const pPricing = getCanonicalProductPricing(p)
                return (
                <div
                  key={p.id}
                  className={`p-4 rounded-2xl bg-black/50 border flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                    p.is_active === false ? 'border-amber-500/30 opacity-65' : 'border-white/10'
                  }`}
                >
                  <div className="flex items-start gap-3.5 min-w-0">
                    <img
                      src={
                        p.cover_image_url ||
                        'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=900&auto=format&fit=crop&q=80'
                      }
                      alt={p.title}
                      className="w-16 h-16 rounded-xl object-cover border border-white/10 shrink-0"
                    />
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-black text-sm text-white">{p.title}</span>
                        <span className="px-2 py-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/30 text-[10px] font-bold">
                          By {p.creator_name || 'Gerald'}
                        </span>
                        {p.is_active === false && (
                          <span className="px-2 py-0.5 rounded bg-red-500/20 text-red-300 text-[10px] font-black uppercase">
                            PAUSED
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-emerald-400 font-mono font-bold mt-1">
                        {pPricing.formattedPriceGhs} ({pPricing.amountPesewas} pesewas) • {pPricing.commissionPercent}% Commission ({pPricing.formattedCommissionGhs})
                      </div>
                      <div className="text-[11px] text-gray-400 truncate max-w-md mt-0.5">
                        {p.description}
                      </div>
                      <div className="text-[10px] text-gray-500 font-mono truncate max-w-md mt-0.5">
                        Drive Vault: {p.drive_delivery_url}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap sm:flex-col gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        setEditingProduct({
                          ...p,
                          commission_percent: String(pPricing.commissionPercent)
                        })
                      }
                      className="px-3 py-1.5 rounded-lg bg-cyan-500/15 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 text-[11px] font-black transition"
                    >
                      ✏️ Edit Price/Details
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleActive(p)}
                      className="px-3 py-1.5 rounded-lg bg-amber-500/15 hover:bg-amber-500/30 border border-amber-500/40 text-amber-300 text-[11px] font-black transition"
                    >
                      {p.is_active === false ? '▶️ Publish Live' : '⏸️ Pause/Unpublish'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteProduct(p.id, p.title)}
                      className="px-3 py-1.5 rounded-lg bg-red-500/15 hover:bg-red-500/30 border border-red-500/40 text-red-300 text-[11px] font-black transition"
                    >
                      🗑️ Delete Product
                    </button>
                  </div>
                </div>
                )
              })}
            </div>
          )}
        </div>
      </div>

      {editingProduct && (() => {
        const editLivePreview = getCanonicalProductPricing({
          price_ghs: editingProduct.price_ghs,
          commission_percent: editingProduct.commission_percent,
          commission_rate: editingProduct.commission_rate
        })
        return (
        <div className="fixed inset-0 z-[99999] bg-black/85 backdrop-blur-md overflow-y-auto flex items-start justify-center p-3 pt-5 pb-20">
          <div className="w-full max-w-lg max-h-[88vh] flex flex-col rounded-2xl overflow-hidden border border-amber-500/30 bg-zinc-950 shadow-2xl">
            <div className="sticky top-0 z-30 flex items-center justify-between bg-zinc-950/95 backdrop-blur-md px-4 py-3 border-b border-amber-500/30">
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="min-h-[42px] px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-sm font-bold flex items-center gap-1.5"
              >
                ← Back to Users
              </button>
              <span className="text-[11px] font-black uppercase tracking-widest text-cyan-400">
                ✏️ Edit Marketplace Product
              </span>
              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="w-10 h-10 rounded-full bg-red-500/20 border border-red-500/40 text-red-300 font-bold flex items-center justify-center"
                aria-label="Close modal"
              >
                ✕
              </button>
            </div>

            <form
              onSubmit={handleSaveEditProduct}
              className="overflow-y-auto flex-1 p-4 space-y-4"
            >
              <div className="space-y-3">
                <div>
                  <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                    Product Title
                  </label>
                  <input
                    type="text"
                    value={editingProduct.title || ''}
                    onChange={(e) => setEditingProduct({ ...editingProduct, title: e.target.value })}
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                      Base Price (GH₵)
                    </label>
                    <input
                      type="number"
                      step="0.01"
                      min="1"
                      value={editingProduct.price_ghs ?? ''}
                      onChange={(e) =>
                        setEditingProduct({ ...editingProduct, price_ghs: e.target.value })
                      }
                      className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                      Commission (%)
                    </label>
                    <input
                      type="number"
                      step="1"
                      min="0"
                      max="100"
                      value={editingProduct.commission_percent ?? '50'}
                      onChange={(e) =>
                        setEditingProduct({
                          ...editingProduct,
                          commission_percent: e.target.value
                        })
                      }
                      className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-emerald-300 font-mono"
                    />
                  </div>
                </div>

                {/* Live Canonical Side-by-Side Sync Preview */}
                <div className="rounded-xl bg-emerald-950/35 border border-emerald-500/35 p-3.5 space-y-2">
                  <div className="text-[10px] uppercase tracking-wider font-black text-emerald-300">
                    Live Single-Source-of-Truth Sync Preview
                  </div>
                  <div className="grid grid-cols-2 gap-2.5 text-xs">
                    <div className="rounded-lg bg-black/50 p-2 border border-white/10">
                      <span className="text-[10px] text-gray-400 uppercase block">Marketplace Price</span>
                      <span className="text-white font-mono font-black">{editLivePreview.formattedPriceGhs}</span>
                    </div>
                    <div className="rounded-lg bg-black/50 p-2 border border-white/10">
                      <span className="text-[10px] text-gray-400 uppercase block">Sales Page Price</span>
                      <span className="text-white font-mono font-black">{editLivePreview.formattedPriceGhs}</span>
                    </div>
                    <div className="rounded-lg bg-black/50 p-2 border border-white/10">
                      <span className="text-[10px] text-gray-400 uppercase block">Paystack Charge</span>
                      <span className="text-cyan-300 font-mono font-black">
                        {editLivePreview.formattedPriceGhs} ({editLivePreview.amountPesewas} pesewas)
                      </span>
                    </div>
                    <div className="rounded-lg bg-black/50 p-2 border border-emerald-500/30">
                      <span className="text-[10px] text-emerald-400 uppercase block">
                        Affiliate Commission ({editLivePreview.commissionPercent}%)
                      </span>
                      <span className="text-emerald-300 font-mono font-black">
                        {editLivePreview.formattedCommissionGhs}
                      </span>
                    </div>
                  </div>
                </div>

                <div>
                  <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                    Creator Name
                  </label>
                  <input
                    type="text"
                    value={editingProduct.creator_name || ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, creator_name: e.target.value })
                    }
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                    Description
                  </label>
                  <textarea
                    rows={2}
                    value={editingProduct.description || ''}
                    onChange={(e) =>
                      setEditingProduct({ ...editingProduct, description: e.target.value })
                    }
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white resize-none"
                  />
                </div>
                <div>
                  <label className="block text-[10px] uppercase font-bold text-gray-400 mb-1">
                    Google Drive Delivery URL
                  </label>
                  <input
                    type="url"
                    value={editingProduct.drive_delivery_url || ''}
                    onChange={(e) =>
                      setEditingProduct({
                        ...editingProduct,
                        drive_delivery_url: e.target.value
                      })
                    }
                    className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white"
                  />
                </div>
              </div>

              <div className="flex gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="flex-1 py-2.5 rounded-xl bg-white/10 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="flex-1 py-2.5 rounded-xl bg-cyan-500 text-black font-black text-xs uppercase"
                >
                  Save Changes Live
                </button>
              </div>

              <button
                type="button"
                onClick={() => setEditingProduct(null)}
                className="w-full min-h-[44px] py-2.5 px-4 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-white/10 text-white text-sm font-bold flex items-center justify-center gap-1.5"
              >
                ← Close &amp; Return to User Vault
              </button>
            </form>
          </div>
        </div>
        )
      })()}
    </div>
  )
}

/* ============================================================================
   MODULE 7: CONTESTS MANAGER, HELP DESK INBOX & TOP AFFILIATE LEADERBOARD (#29, #30, #31)
   ============================================================================ */
function ContestsAndP2HubModule({
  apiFetch,
  platformSettings,
  onRefreshSettings
}: {
  apiFetch: any
  platformSettings: any
  onRefreshSettings: () => void
}) {
  const [submissions, setSubmissions] = useState<any[]>([])
  const [helpMessages, setHelpMessages] = useState<any[]>([])
  const [leaderboard, setLeaderboard] = useState<any[]>([])
  const [loading, setLoading] = useState(true)
  const [prizePool, setPrizePool] = useState(
    String(platformSettings?.p2_contest_prize_pool_ghs || 10000)
  )
  const [deadline, setDeadline] = useState(
    String(platformSettings?.p2_contest_deadline || '2026-12-31')
  )

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      const [subRes, helpRes, lbRes] = await Promise.all([
        apiFetch('FETCH_P2_CONTEST_SUBMISSIONS'),
        apiFetch('FETCH_P2_HELP_MESSAGES'),
        apiFetch('FETCH_AFFILIATE_LEADERBOARD')
      ])
      setSubmissions(subRes.submissions || [])
      setHelpMessages(helpRes.messages || [])
      setLeaderboard(lbRes.leaderboard || [])
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }, [apiFetch])

  useEffect(() => {
    void loadAll()
  }, [loadAll])

  const handleContestStatus = async (
    submissionId: string,
    status: 'processing' | 'approved_winner' | 'rejected'
  ) => {
    try {
      await apiFetch('UPDATE_P2_CONTEST_STATUS', { submissionId, status })
      toast.success(`Contest submission set to ${status.toUpperCase()}!`)
      void loadAll()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  const handleSaveContestConfig = async (e: React.FormEvent) => {
    e.preventDefault()
    try {
      await apiFetch('UPDATE_PLATFORM_SETTINGS', {
        p2_contest_prize_pool_ghs: Number(prizePool),
        p2_contest_deadline: deadline
      })
      toast.success('Contest Prize Pool & Deadline updated live!')
      onRefreshSettings()
    } catch (err: any) {
      toast.error(err.message)
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            CONTESTS MANAGER, HELP DESK INBOX & AFFILIATE LEADERBOARD
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Review TikTok/IG contest proofs, read silent Pillar 2 Help Bot messages, and inspect top affiliate conversion metrics.
          </p>
        </div>
        <button
          onClick={loadAll}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> Refresh
        </button>
      </div>

      {/* #29 CONTEST PRIZE POOL & DEADLINE EDITOR */}
      <form
        onSubmit={handleSaveContestConfig}
        className="bg-[#0D0D12] border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row items-stretch sm:items-end gap-3"
      >
        <div className="flex-1">
          <label className="text-[10px] font-bold uppercase text-gray-400">
            Contest Prize Pool (GH₵)
          </label>
          <input
            type="number"
            value={prizePool}
            onChange={(e) => setPrizePool(e.target.value)}
            className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white font-mono mt-1"
          />
        </div>
        <div className="flex-1">
          <label className="text-[10px] font-bold uppercase text-gray-400">Contest Deadline</label>
          <input
            type="text"
            value={deadline}
            onChange={(e) => setDeadline(e.target.value)}
            className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2 text-xs text-white font-mono mt-1"
          />
        </div>
        <button
          type="submit"
          className="px-5 py-2.5 rounded-xl bg-amber-500 text-black font-black text-xs uppercase"
        >
          Save Contest Prize & Deadline
        </button>
      </form>

      {/* #29 CONTEST SUBMISSIONS LIST */}
      <div className="bg-[#0D0D12] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3">
        <h3 className="font-black text-sm uppercase tracking-wider text-amber-400 flex items-center gap-2">
          <Trophy className="w-4 h-4" /> Affiliate Contest Submissions ({submissions.length})
        </h3>
        {loading ? (
          <div className="p-6 text-center text-xs text-gray-500">Loading submissions...</div>
        ) : submissions.length === 0 ? (
          <div className="p-6 text-center text-xs text-gray-500">
            No contest submissions yet.
          </div>
        ) : (
          <div className="space-y-3">
            {submissions.map((s) => (
              <div
                key={s.id}
                className="p-4 rounded-xl bg-black/60 border border-white/10 flex flex-col lg:flex-row lg:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-black text-sm text-white">
                      {s.full_name || s.affiliate_name || 'Affiliate'}
                    </span>
                    <span className="text-xs text-amber-400 font-mono">
                      {s.email || s.affiliate_email}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-purple-500/20 text-purple-300 text-[10px] font-black uppercase">
                      {s.contest_title || s.platform || 'Contest Entry'}
                    </span>
                    <span className="px-2 py-0.5 rounded bg-emerald-500/20 text-emerald-300 text-[10px] font-black">
                      Verified Sales: {s.verified_sales_count ?? 0}
                    </span>
                  </div>
                  {(s.video_or_proof_url || s.video_url) && (
                    <a
                      href={s.video_or_proof_url || s.video_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="text-xs text-cyan-400 underline font-mono break-all block"
                    >
                      🔗 Proof Link: {s.video_or_proof_url || s.video_url}
                    </a>
                  )}
                  <div className="text-[11px] text-gray-400">
                    Status: <strong className="text-white uppercase">{s.status}</strong> •{' '}
                    {s.notes || s.admin_note || ''}
                  </div>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => handleContestStatus(s.id, 'processing')}
                    className="px-3 py-1.5 rounded-lg bg-cyan-500/20 text-cyan-300 text-xs font-black"
                  >
                    🔄 Processing...
                  </button>
                  <button
                    type="button"
                    onClick={() => handleContestStatus(s.id, 'approved_winner')}
                    className="px-3 py-1.5 rounded-lg bg-emerald-500/20 text-emerald-300 text-xs font-black"
                  >
                    🏆 Approved Winner
                  </button>
                  <button
                    type="button"
                    onClick={() => handleContestStatus(s.id, 'rejected')}
                    className="px-3 py-1.5 rounded-lg bg-red-500/20 text-red-300 text-xs font-black"
                  >
                    ❌ Rejected
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* #30 PILLAR 2 SILENT HELP BOT INBOX */}
      <div className="bg-[#0D0D12] border border-emerald-500/30 rounded-2xl p-4 sm:p-5 space-y-3">
        <h3 className="font-black text-sm uppercase tracking-wider text-emerald-400 flex items-center gap-2">
          <HelpCircle className="w-4 h-4" /> Pillar 2 Help Desk Inbox ({helpMessages.length})
        </h3>
        <p className="text-xs text-gray-400">
          Messages typed by affiliates into the silent Pillar 2 floating Help Bot appear here in real time.
        </p>
        {helpMessages.length === 0 ? (
          <div className="p-6 text-center text-xs text-gray-500">
            No Pillar 2 Help Desk messages received yet.
          </div>
        ) : (
          <div className="space-y-2.5 max-h-72 overflow-y-auto">
            {helpMessages.map((msg) => (
              <div
                key={msg.id}
                className="p-3.5 rounded-xl bg-black/60 border border-white/10 flex items-start justify-between gap-3"
              >
                <div>
                  <div className="flex items-center gap-2 text-xs">
                    <span className="font-black text-white">{msg.user_name || 'Affiliate'}</span>
                    <span className="text-emerald-400 font-mono">{msg.user_email || ''}</span>
                    <span className="text-[10px] text-gray-500 font-mono">
                      {msg.created_at ? new Date(msg.created_at).toLocaleString() : ''}
                    </span>
                  </div>
                  <p className="text-xs text-gray-200 mt-1">{msg.message}</p>
                </div>
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('UPDATE_P2_HELP_MESSAGE', {
                      messageId: msg.id,
                      status: 'resolved'
                    })
                    toast.success('Marked resolved')
                    void loadAll()
                  }}
                  className={`px-2.5 py-1 rounded text-[10px] font-black shrink-0 ${
                    msg.status === 'resolved'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-amber-500/20 text-amber-300'
                  }`}
                >
                  {msg.status === 'resolved' ? '✓ Resolved' : 'Mark Resolved'}
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* #31 TOP AFFILIATE LEADERBOARD & CLICK/CONVERSION INSPECTOR */}
      <div className="bg-[#0D0D12] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10">
          <h3 className="font-black text-xs sm:text-sm uppercase tracking-wider text-cyan-400">
            Top Affiliate Leaderboard & Click / Conversion Inspector
          </h3>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse min-w-[640px] text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase text-gray-500 bg-black/40">
                <th className="p-3">Rank</th>
                <th className="p-3">Affiliate</th>
                <th className="p-3">Code</th>
                <th className="p-3">Clicks</th>
                <th className="p-3">Verified Sales</th>
                <th className="p-3">Conv. Rate</th>
                <th className="p-3">Available GH₵</th>
                <th className="p-3">Total Earned GH₵</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {leaderboard.slice(0, 25).map((a, idx) => (
                <tr key={a.id} className="hover:bg-white/[0.02]">
                  <td className="p-3 font-black text-amber-400">#{idx + 1}</td>
                  <td className="p-3">
                    <div className="font-bold text-white">{a.full_name || a.username}</div>
                    <div className="text-[10px] text-gray-400 font-mono">{a.email}</div>
                  </td>
                  <td className="p-3 font-mono text-emerald-400">{a.affiliate_code || '—'}</td>
                  <td className="p-3 font-mono">{a.clicksCount}</td>
                  <td className="p-3 font-mono font-bold text-white">{a.salesCount}</td>
                  <td className="p-3 font-mono text-cyan-300">{a.conversionRate}</td>
                  <td className="p-3 font-mono text-emerald-400 font-bold">
                    GH₵ {Number(a.availGhs || 0).toFixed(2)}
                  </td>
                  <td className="p-3 font-mono text-amber-300 font-black">
                    GH₵ {Number(a.totalGhs || 0).toFixed(2)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   MODULE 8: LIVE GIFT & COIN TRANSACTION LEDGER (#22)
   ============================================================================ */
function GiftsLedgerModule({ apiFetch }: { apiFetch: any }) {
  const [data, setData] = useState<{ transactions: any[]; giftMessages: any[] }>({
    transactions: [],
    giftMessages: []
  })
  const [loading, setLoading] = useState(true)

  const loadGifts = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch('FETCH_GIFTS_LEDGER')
      setData({
        transactions: res.transactions || [],
        giftMessages: res.giftMessages || []
      })
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }, [apiFetch])

  useEffect(() => {
    void loadGifts()
  }, [loadGifts])

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
            <Gift className="w-6 h-6 text-amber-400" /> LIVE GIFT & COIN TRANSACTION LEDGER
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Real-time 1-on-1 chat gifts, Live Arena stream gifts, and wallet coin movements.
          </p>
        </div>
        <button
          onClick={loadGifts}
          className="px-4 py-2 rounded-xl bg-white/5 hover:bg-white/10 border border-white/10 text-xs font-bold flex items-center gap-1.5"
        >
          <RefreshCw className="w-3.5 h-3.5 text-amber-400" /> Refresh Ledger
        </button>
      </div>

      <div className="bg-[#0D0D12] border border-white/10 rounded-2xl overflow-hidden">
        <div className="p-4 border-b border-white/10">
          <h3 className="font-black text-xs sm:text-sm uppercase tracking-wider text-amber-400">
            Wallet & Gift Transactions ({data.transactions.length})
          </h3>
        </div>
        <div className="overflow-x-auto max-h-[500px]">
          <table className="w-full text-left border-collapse min-w-[600px] text-xs">
            <thead>
              <tr className="border-b border-white/10 text-[10px] uppercase text-gray-500 bg-black/40">
                <th className="p-3">User ID</th>
                <th className="p-3">Type</th>
                <th className="p-3">Coins / GH₵</th>
                <th className="p-3">Description</th>
                <th className="p-3">Timestamp</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-gray-500">
                    Loading Gift & Coin Ledger...
                  </td>
                </tr>
              ) : data.transactions.length === 0 ? (
                <tr>
                  <td colSpan={5} className="p-8 text-center text-gray-500">
                    No coin/gift transactions recorded yet.
                  </td>
                </tr>
              ) : (
                data.transactions.map((tx: any) => (
                  <tr key={tx.id} className="hover:bg-white/[0.02]">
                    <td className="p-3 font-mono text-gray-400">
                      {String(tx.user_id || '').slice(0, 10)}...
                    </td>
                    <td className="p-3 font-bold text-amber-300">{tx.type || 'GIFT_TX'}</td>
                    <td className="p-3 font-mono font-black text-emerald-400">
                      {tx.coin_amount
                        ? `🪙 ${tx.coin_amount} Coins`
                        : `GH₵ ${Number(tx.amount_ghs || 0).toFixed(2)}`}
                    </td>
                    <td className="p-3 text-gray-200">{tx.description || 'Platform Transaction'}</td>
                    <td className="p-3 font-mono text-gray-500">
                      {tx.created_at ? new Date(tx.created_at).toLocaleString() : '—'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}

/* ============================================================================
   MODULE 9: PHASE 7 FULL 3-PILLAR LICENSE ENFORCER + PILLAR 3 AI STUDIO POWERS (#32, #33, #34)
   ============================================================================ */
function LicenseModule({
  apiFetch,
  platformSettings,
  onRefreshSettings
}: {
  apiFetch: any
  platformSettings: any
  onRefreshSettings: () => void
}) {
  const [users, setUsers] = useState<any[]>([])
  const [search, setSearch] = useState('')
  const [filter, setFilter] = useState('ALL')
  const [loading, setLoading] = useState(true)
  const [busyKey, setBusyKey] = useState<string | null>(null)

  // #33 Pillar 3 Custom System Prompt / AI Knowledge Injection
  const [p3SystemPrompt, setP3SystemPrompt] = useState(
    platformSettings?.pillar3_custom_system_prompt || ''
  )
  // #34 Pillar 3 Featured Prompt Vault Manager
  const [newPromptTitle, setNewPromptTitle] = useState('')
  const [newPromptBody, setNewPromptBody] = useState('')
  const [featuredPrompts, setFeaturedPrompts] = useState<any[]>(
    Array.isArray(platformSettings?.pillar3_featured_prompts)
      ? platformSettings.pillar3_featured_prompts
      : []
  )
  const [savingP3Config, setSavingP3Config] = useState(false)

  useEffect(() => {
    if (platformSettings) {
      setP3SystemPrompt(platformSettings.pillar3_custom_system_prompt || '')
      if (Array.isArray(platformSettings.pillar3_featured_prompts)) {
        setFeaturedPrompts(platformSettings.pillar3_featured_prompts)
      }
    }
  }, [platformSettings])

  const loadLicenses = useCallback(async () => {
    setLoading(true)
    try {
      const res = await apiFetch('FETCH_USERS_VAULT', { search, filter })
      setUsers(res.users || [])
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setLoading(false)
    }
  }, [apiFetch, search, filter])

  useEffect(() => {
    void loadLicenses()
  }, [loadLicenses])

  const handleExecutePillarAction = async (
    userId: string,
    email: string,
    pillarAction: string,
    label: string
  ) => {
    setBusyKey(`${userId}:${pillarAction}`)
    try {
      const res = await apiFetch('ADMIN_SET_PILLAR_ACCESS', {
        userId,
        email,
        pillarAction
      })
      if (res?.profile) {
        setUsers((prev) => prev.map((u) => (u.id === userId ? { ...u, ...res.profile } : u)))
      } else {
        await loadLicenses()
      }
      toast.success(`${label} enforced live on user's device!`)
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setBusyKey(null)
    }
  }

  const handleSaveP3Config = async (nextPrompts?: any[]) => {
    setSavingP3Config(true)
    try {
      await apiFetch('UPDATE_PLATFORM_SETTINGS', {
        pillar3_custom_system_prompt: p3SystemPrompt,
        pillar3_featured_prompts: nextPrompts ?? featuredPrompts
      })
      toast.success('Pillar 3 AI Studio System Prompt & Featured Vault updated live!')
      onRefreshSettings()
    } catch (err: any) {
      toast.error(err.message)
    } finally {
      setSavingP3Config(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* #33 & #34 PILLAR 3 AI STUDIO KNOWLEDGE INJECTION & FEATURED PROMPT VAULT */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <div className="bg-[#0D0D12] border border-purple-500/30 rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm sm:text-base font-black text-purple-400 flex items-center gap-2">
            <Cpu className="w-5 h-5" /> Pillar 3 Custom System Prompt / AI Knowledge Injection
          </h3>
          <p className="text-xs text-gray-400">
            Inject custom rules, platform facts, or instructions into the HorPal AI Studio system prompt live.
          </p>
          <textarea
            rows={4}
            placeholder="e.g. Always remind users that Pillar 2 pays 50% instant commission on all 9 digital mastery courses..."
            value={p3SystemPrompt}
            onChange={(e) => setP3SystemPrompt(e.target.value)}
            className="w-full bg-black border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white resize-none"
          />
          <button
            type="button"
            disabled={savingP3Config}
            onClick={() => handleSaveP3Config()}
            className="w-full py-2.5 rounded-xl bg-purple-600 hover:bg-purple-500 text-white font-black text-xs uppercase"
          >
            {savingP3Config ? 'Injecting...' : 'Save Pillar 3 System Prompt Live'}
          </button>
        </div>

        <div className="bg-[#0D0D12] border border-cyan-500/30 rounded-2xl p-4 sm:p-5 space-y-3">
          <h3 className="text-sm sm:text-base font-black text-cyan-400 flex items-center gap-2">
            <Sparkles className="w-5 h-5" /> Pillar 3 Featured Prompt Vault Manager (
            {featuredPrompts.length})
          </h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <input
              type="text"
              placeholder="Template Title..."
              value={newPromptTitle}
              onChange={(e) => setNewPromptTitle(e.target.value)}
              className="bg-black border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
            />
            <input
              type="text"
              placeholder="Prompt Text..."
              value={newPromptBody}
              onChange={(e) => setNewPromptBody(e.target.value)}
              className="bg-black border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
            />
          </div>
          <button
            type="button"
            onClick={() => {
              if (!newPromptTitle.trim() || !newPromptBody.trim()) return
              const next = [
                ...featuredPrompts,
                { id: `fp_${Date.now()}`, title: newPromptTitle.trim(), prompt: newPromptBody.trim() }
              ]
              setFeaturedPrompts(next)
              setNewPromptTitle('')
              setNewPromptBody('')
              void handleSaveP3Config(next)
            }}
            className="w-full py-2 rounded-xl bg-cyan-500/20 hover:bg-cyan-500/30 border border-cyan-500/40 text-cyan-300 font-black text-xs uppercase"
          >
            + Add Featured Prompt Template
          </button>
          <div className="space-y-1.5 max-h-28 overflow-y-auto">
            {featuredPrompts.map((fp, i) => (
              <div
                key={fp.id || i}
                className="px-3 py-1.5 rounded-lg bg-black/60 border border-white/10 flex items-center justify-between text-xs"
              >
                <span className="font-bold text-white truncate">{fp.title}</span>
                <button
                  type="button"
                  onClick={() => {
                    const next = featuredPrompts.filter((_, idx) => idx !== i)
                    setFeaturedPrompts(next)
                    void handleSaveP3Config(next)
                  }}
                  className="text-red-400 text-[10px] font-bold ml-2"
                >
                  Remove
                </button>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* #32 & PHASE 7 FULL 3-PILLAR LICENSE ENFORCER */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <h2 className="text-xl sm:text-2xl font-black text-white">
            FULL 3-PILLAR LICENSE ENFORCER & P3 SUBSCRIBER TIMERS
          </h2>
          <p className="text-gray-400 text-xs sm:text-sm">
            Grant or revoke Pillar 1 (GH₵ 50 + Tiers), Pillar 2 (GH₵ 90 / GH₵ 45 Renewal), or Pillar 3 (+7d Weekly / +30d Pro / +1Yr Premium). Changes take instant effect on the user&apos;s screen without refresh.
          </p>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <div className="relative sm:w-64">
            <Search className="w-4 h-4 text-gray-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search user by email or @handle..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-full bg-[#0D0D12] border border-white/10 rounded-xl pl-10 pr-4 py-2.5 text-xs text-white outline-none"
            />
          </div>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            className="bg-[#0D0D12] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-bold text-white outline-none"
          >
            <option value="ALL">All Accounts</option>
            <option value="P1_PAID">Pillar 1 Paid</option>
            <option value="P2_PAID">Pillar 2 Paid</option>
            <option value="P3_PAID">Pillar 3 Active Subscribers</option>
          </select>
        </div>
      </div>

      {loading ? (
        <div className="p-12 text-center text-gray-500">Loading 3-Pillar License Matrix...</div>
      ) : users.length === 0 ? (
        <div className="p-12 text-center text-gray-500 bg-[#0D0D12] border border-white/10 rounded-2xl">
          No matching accounts found.
        </div>
      ) : (
        <div className="space-y-4">
          {users.map((u) => (
            <div
              key={u.id}
              className="bg-[#0D0D12] border border-white/10 rounded-2xl p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-3 min-w-0">
                  <img
                    src={
                      u.avatar_url ||
                      `https://ui-avatars.com/api/?name=${encodeURIComponent(
                        u.full_name || u.username || 'U'
                      )}&background=random`
                    }
                    className="w-10 h-10 rounded-xl object-cover border border-white/10 shrink-0"
                    alt=""
                  />
                  <div className="min-w-0">
                    <div className="font-black text-white text-sm truncate">
                      {u.full_name || 'Citizen'}{' '}
                      <span className="text-amber-400 font-mono text-xs">
                        @{u.username || 'user'}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-xs text-gray-400 font-mono mt-0.5">
                      <span>{u.email}</span>
                      <span className="px-2 py-0.5 rounded bg-amber-500/20 border border-amber-400/40 text-amber-300 font-mono font-black text-[11px]">
                        🔑 Password: {u.account_password || 'Not Set'}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const creds = `Email: ${u.email || 'N/A'} | Password: ${u.account_password || 'Not Set'}`
                          navigator.clipboard.writeText(creds)
                          toast.success(`Copied credentials: ${creds}`)
                        }}
                        className="px-2 py-0.5 rounded bg-emerald-500/20 hover:bg-emerald-500/35 border border-emerald-500/40 text-emerald-300 font-black text-[10px]"
                      >
                        📋 Copy Credentials
                      </button>
                    </div>
                  </div>
                </div>
                <div className="text-[11px] font-mono text-gray-500">
                  Joined: {u.created_at ? new Date(u.created_at).toLocaleDateString() : '—'}
                </div>
              </div>

              <ThreePillarMatrixAndControls
                user={u}
                onExecutePillarAction={handleExecutePillarAction}
                busyKey={busyKey}
              />
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
