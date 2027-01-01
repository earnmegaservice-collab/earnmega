// Authoritative Monthly USD Pay Ranges & Payout Preferences for HorPal Specialists.
// Zero dependencies — safe to import in both Server and Client Components.

export interface ProMonthlyPayRange {
  minUsd: number;
  maxUsd: number;
  cadence: 'monthly';
}

export const PRO_GLOBAL_MIN_USD = 300;
export const PRO_GLOBAL_MAX_USD = 3500;

export const PRO_PAYOUT_METHODS = [
  'Mobile Money',
  'Bank Transfer',
  'USDT / International Transfer',
] as const;

export type ProPayoutMethod = (typeof PRO_PAYOUT_METHODS)[number];

export const SERVICE_MONTHLY_PAY_USD: Record<string, ProMonthlyPayRange> = {
  // Home & Family Care
  'nanny-childcare': { minUsd: 350, maxUsd: 950, cadence: 'monthly' },
  'house-help-domestic': { minUsd: 300, maxUsd: 750, cadence: 'monthly' },
  'home-office-cleaning': { minUsd: 350, maxUsd: 900, cadence: 'monthly' },
  'private-chef-catering': { minUsd: 650, maxUsd: 1800, cadence: 'monthly' },
  'elderly-home-care': { minUsd: 400, maxUsd: 1100, cadence: 'monthly' },
  // Digital & Tech Pros
  'web-app-dev': { minUsd: 1200, maxUsd: 3500, cadence: 'monthly' },
  'brand-logo-design': { minUsd: 650, maxUsd: 1800, cadence: 'monthly' },
  'social-media-ads': { minUsd: 700, maxUsd: 2000, cadence: 'monthly' },
  'video-editing-reels': { minUsd: 650, maxUsd: 1900, cadence: 'monthly' },
  'copywriting-cv': { minUsd: 500, maxUsd: 1400, cadence: 'monthly' },
  'virtual-assistant': { minUsd: 550, maxUsd: 1300, cadence: 'monthly' },
  'ai-automation': { minUsd: 1100, maxUsd: 3000, cadence: 'monthly' },
  'online-tutoring': { minUsd: 500, maxUsd: 1500, cadence: 'monthly' },
  // Repairs, Trades & Property
  'home-repairs-tech': { minUsd: 550, maxUsd: 1500, cadence: 'monthly' },
  'handyman-home-repairs': { minUsd: 450, maxUsd: 1200, cadence: 'monthly' },
  'interior-painting': { minUsd: 500, maxUsd: 1400, cadence: 'monthly' },
  // Events, Beauty & Lifestyle
  'event-photography': { minUsd: 700, maxUsd: 2200, cadence: 'monthly' },
  'makeup-hair-grooming': { minUsd: 450, maxUsd: 1300, cadence: 'monthly' },
  'event-decor-planning': { minUsd: 750, maxUsd: 2400, cadence: 'monthly' },
  'personal-fitness': { minUsd: 550, maxUsd: 1600, cadence: 'monthly' },
  'vip-chauffeur': { minUsd: 500, maxUsd: 1400, cadence: 'monthly' },
};

export function getServiceMonthlyPayUsd(svc?: {
  slug?: string | null;
  pro_monthly_pay_min_usd?: number | null;
  pro_monthly_pay_max_usd?: number | null;
} | null): ProMonthlyPayRange {
  const dbMin = Number(svc?.pro_monthly_pay_min_usd);
  const dbMax = Number(svc?.pro_monthly_pay_max_usd);
  if (
    Number.isFinite(dbMin) &&
    Number.isFinite(dbMax) &&
    dbMin > 0 &&
    dbMax >= dbMin
  ) {
    return {
      minUsd: Math.round(dbMin),
      maxUsd: Math.round(dbMax),
      cadence: 'monthly',
    };
  }
  const slug = String(svc?.slug || '').trim().toLowerCase();
  if (slug && SERVICE_MONTHLY_PAY_USD[slug]) {
    return SERVICE_MONTHLY_PAY_USD[slug];
  }
  return { minUsd: 400, maxUsd: 1200, cadence: 'monthly' };
}

export function sanitizePayoutMethod(raw: unknown): ProPayoutMethod {
  const str = String(raw || '').trim();
  const match = PRO_PAYOUT_METHODS.find((m) => m.toLowerCase() === str.toLowerCase());
  return match || 'Mobile Money';
}
