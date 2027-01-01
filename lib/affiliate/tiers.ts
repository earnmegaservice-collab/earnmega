// Affiliate Performance Tier System (Bronze -> Silver -> Gold -> Diamond VIP)

export type AffiliateTierId = 'bronze' | 'silver' | 'gold' | 'diamond';

export interface AffiliateTierInfo {
  id: AffiliateTierId;
  label: string;
  badge: string;
  minSales: number;
  nextTierLabel: string | null;
  nextTierTarget: number | null;
  progressPct: number;
  colorClass: string;
  accentHex: string;
}

const TIERS: Array<{
  id: AffiliateTierId;
  label: string;
  badge: string;
  minSales: number;
  colorClass: string;
  accentHex: string;
}> = [
  {
    id: 'bronze',
    label: 'Bronze',
    badge: '🥉 Bronze Partner',
    minSales: 0,
    colorClass: 'bg-amber-800/30 border-amber-600/50 text-amber-200',
    accentHex: '#d97706',
  },
  {
    id: 'silver',
    label: 'Silver',
    badge: '🥈 Silver Partner',
    minSales: 3,
    colorClass: 'bg-slate-400/20 border-slate-300/50 text-slate-100',
    accentHex: '#cbd5e1',
  },
  {
    id: 'gold',
    label: 'Gold',
    badge: '🥇 Gold Partner',
    minSales: 10,
    colorClass: 'bg-amber-500/25 border-amber-400/65 text-amber-200',
    accentHex: '#f5c451',
  },
  {
    id: 'diamond',
    label: 'Diamond VIP',
    badge: '💎 Diamond VIP',
    minSales: 25,
    colorClass: 'bg-cyan-500/25 border-cyan-300/70 text-cyan-100',
    accentHex: '#22d3ee',
  },
];

export function getAffiliateTier(verifiedSalesCount: number): AffiliateTierInfo {
  const sales = Math.max(0, Math.floor(Number(verifiedSalesCount || 0)));
  let currentIdx = 0;
  for (let i = TIERS.length - 1; i >= 0; i--) {
    if (sales >= TIERS[i].minSales) {
      currentIdx = i;
      break;
    }
  }
  const current = TIERS[currentIdx];
  const next = TIERS[currentIdx + 1] || null;

  const progressPct = next
    ? Math.min(
        100,
        Math.max(
          0,
          Math.round(((sales - current.minSales) / Math.max(1, next.minSales - current.minSales)) * 100)
        )
      )
    : 100;

  return {
    id: current.id,
    label: current.label,
    badge: current.badge,
    minSales: current.minSales,
    nextTierLabel: next?.label || null,
    nextTierTarget: next?.minSales || null,
    progressPct,
    colorClass: current.colorClass,
    accentHex: current.accentHex,
  };
}
