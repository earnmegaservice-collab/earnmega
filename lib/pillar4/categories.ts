// Shared Category-First Marketplace Config & Preference Builder Schemas for Pillar 4 (HorPal Services).
// Strictly white-label and safe to import in both client components and server API routes.

export type CategoryGroupId = 'home_care' | 'digital' | 'trades' | 'events_lifestyle';

export interface CategoryBoxMeta {
  id: CategoryGroupId;
  emoji: string;
  title: string;
  shortTitle: string;
  badge: string;
  tagline: string;
  coverImage: string;
  accentGradient: string;
  borderClass: string;
  slugs: string[];
}

export const CATEGORY_BOXES: CategoryBoxMeta[] = [
  {
    id: 'home_care',
    emoji: '🏠',
    title: 'Home & Family Care',
    shortTitle: 'Home & Care',
    badge: 'Local In-Person • Vetted & Background-Checked',
    tagline: 'Nannies, trusted house help, deep cleaning, private chefs & elderly care.',
    coverImage: '/images/services/nanny-childcare.webp',
    accentGradient: 'from-amber-500/25 via-[#15110A] to-[#0B0B12]',
    borderClass: 'border-[#E8BD54]/45 hover:border-[#F6E3A1]',
    slugs: [
      'nanny-childcare',
      'house-help-domestic',
      'home-office-cleaning',
      'private-chef-catering',
      'elderly-home-care',
    ],
  },
  {
    id: 'digital',
    emoji: '💻',
    title: 'Digital & Tech Pros',
    shortTitle: 'Digital & Tech',
    badge: '100% Remote • Worldwide across 206 Countries',
    tagline: 'Web/app engineering, luxury branding, viral ads, video editing, AI & tutoring.',
    coverImage: '/images/services/web-app-dev.webp',
    accentGradient: 'from-emerald-500/20 via-[#0A1312] to-[#0B0B12]',
    borderClass: 'border-emerald-400/40 hover:border-emerald-300',
    slugs: [
      'web-app-dev',
      'brand-logo-design',
      'social-media-ads',
      'video-editing-reels',
      'copywriting-cv',
      'virtual-assistant',
      'ai-automation',
      'online-tutoring',
    ],
  },
  {
    id: 'trades',
    emoji: '🔧',
    title: 'Repairs, Trades & Property',
    shortTitle: 'Repairs & Trades',
    badge: 'Local In-Person • Certified Technicians',
    tagline: 'Electrical, plumbing, AC servicing, carpentry, handyman & interior painting.',
    coverImage: '/images/services/handyman-home-repairs.webp',
    accentGradient: 'from-sky-500/20 via-[#0B1117] to-[#0B0B12]',
    borderClass: 'border-sky-400/40 hover:border-sky-300',
    slugs: [
      'home-repairs-tech',
      'handyman-home-repairs',
      'interior-painting',
    ],
  },
  {
    id: 'events_lifestyle',
    emoji: '🎉',
    title: 'Events, Beauty & Lifestyle',
    shortTitle: 'Events & VIP',
    badge: 'Local In-Person • On-Demand VIP',
    tagline: 'Photography, makeup & grooming, luxury event styling, fitness & VIP chauffeurs.',
    coverImage: '/images/services/event-decor-planning.webp',
    accentGradient: 'from-purple-500/20 via-[#120D1A] to-[#0B0B12]',
    borderClass: 'border-purple-400/40 hover:border-purple-300',
    slugs: [
      'event-photography',
      'makeup-hair-grooming',
      'event-decor-planning',
      'personal-fitness',
      'vip-chauffeur',
    ],
  },
];

export const CATEGORY_BOX_MAP: Record<CategoryGroupId, CategoryBoxMeta> = {
  home_care: CATEGORY_BOXES[0],
  digital: CATEGORY_BOXES[1],
  trades: CATEGORY_BOXES[2],
  events_lifestyle: CATEGORY_BOXES[3],
};

export function resolveCategoryGroup(svc: {
  category_group?: string | null;
  slug?: string | null;
  track?: string | null;
}): CategoryGroupId {
  const explicit = String(svc?.category_group || '').trim();
  if (
    explicit === 'home_care' ||
    explicit === 'digital' ||
    explicit === 'trades' ||
    explicit === 'events_lifestyle'
  ) {
    return explicit;
  }
  const slug = String(svc?.slug || '').toLowerCase();
  for (const box of CATEGORY_BOXES) {
    if (box.slugs.includes(slug)) return box.id;
  }
  return svc?.track === 'in_person' ? 'events_lifestyle' : 'digital';
}

export interface ConciergePowerAddon {
  id: string;
  label: string;
  price_ghs: number;
  description: string;
  recommendedFor?: CategoryGroupId[];
  emoji: string;
}

export const CONCIERGE_POWER_ADDONS: ConciergePowerAddon[] = [
  {
    id: 'warranty_30d',
    emoji: '🛡️',
    label: '30-Day Free Replacement Warranty',
    price_ghs: 120,
    description: 'Priority zero-fee specialist replacement within 30 days — ideal for family & domestic placements.',
    recommendedFor: ['home_care', 'trades', 'events_lifestyle'],
  },
  {
    id: 'express_24h_placement',
    emoji: '⚡',
    label: 'Express 24h Priority Placement',
    price_ghs: 100,
    description: 'Skip the standard queue — our dispatch team prioritizes your match inside 24 hours.',
  },
  {
    id: 'verified_dossier',
    emoji: '📄',
    label: 'Verified ID & Reference Dossier',
    price_ghs: 75,
    description: 'Receive a digital vetting summary covering identity confirmation and experience checks.',
  },
];

export const PREFERRED_LANGUAGE_OPTIONS = [
  'English',
  'Twi / Local',
  'French',
  'Spanish',
  'Other',
];

export const PREFERRED_AGE_OPTIONS = [
  '20 – 28 yrs',
  '29 – 38 yrs',
  '39 – 50+ yrs',
  'Any Age',
];

export const EXPERIENCE_LEVEL_OPTIONS = [
  { id: 'standard', label: 'Standard Vetted (2+ yrs)', note: 'ID-verified & screened' },
  { id: 'senior', label: 'Senior Executive Pro (5+ yrs)', note: 'Top-rated track record' },
  { id: 'certified', label: 'Certified / Trained Specialist', note: 'Formal training / license' },
];

export interface ArrangementOption {
  id: string;
  label: string;
  subtitle: string;
  mappedTier: 'standard' | 'pro' | 'vip';
}

export function getArrangementOptions(slug: string, categoryGroup: CategoryGroupId): ArrangementOption[] {
  if (slug === 'nanny-childcare' || slug === 'house-help-domestic' || slug === 'elderly-home-care') {
    return [
      { id: 'one_time', label: 'One-Time Visit', subtitle: 'Single shift / trial day', mappedTier: 'standard' },
      { id: 'part_time', label: 'Part-Time / Weekends', subtitle: 'Flexible recurring days', mappedTier: 'pro' },
      { id: 'live_out', label: 'Daily Live-Out', subtitle: 'Full-time weekday support', mappedTier: 'pro' },
      { id: 'live_in', label: 'Live-In', subtitle: 'Dedicated resident placement', mappedTier: 'vip' },
    ];
  }
  if (categoryGroup === 'home_care') {
    return [
      { id: 'one_time', label: 'One-Time Visit', subtitle: 'Single booking', mappedTier: 'standard' },
      { id: 'part_time', label: 'Part-Time / Weekends', subtitle: 'Priority multi-room / feast', mappedTier: 'pro' },
      { id: 'live_out', label: 'Executive Full-Day', subtitle: 'Dedicated specialist team', mappedTier: 'pro' },
      { id: 'live_in', label: 'VIP Grand Package', subtitle: 'Full crew & luxury scope', mappedTier: 'vip' },
    ];
  }
  if (categoryGroup === 'events_lifestyle') {
    return [
      { id: 'one_time', label: 'Essential Session', subtitle: 'Core package coverage', mappedTier: 'standard' },
      { id: 'part_time', label: 'Signature Pro', subtitle: 'Most popular experience', mappedTier: 'pro' },
      { id: 'live_in', label: 'VIP Red-Carpet', subtitle: 'Full priority luxury tier', mappedTier: 'vip' },
    ];
  }
  return [];
}

const SERVICE_DUTY_CHIPS: Record<string, string[]> = {
  'nanny-childcare': [
    'Newborn/Infant Care',
    'School Runs',
    'Homework Help',
    'Meal Prep',
    'CPR Aware',
    'Light Tidying',
    'Bedtime Routine',
  ],
  'house-help-domestic': [
    'Deep Cleaning',
    'Laundry & Ironing',
    'Cooking',
    'Pet Friendly',
    'Grocery Errands',
    'Organizing Wardrobes',
  ],
  'elderly-home-care': [
    'Medication Reminders',
    'Mobility Support',
    'Meal Prep',
    'Companionship',
    'Light Housekeeping',
    'Overnight Watch',
    'Family WhatsApp Updates',
  ],
  'home-office-cleaning': [
    'Kitchen & Bathrooms',
    'Inside Fridge & Oven',
    'Windows & Glass',
    'Post-Event Reset',
    'Move-In / Move-Out',
    'Eco Supplies Needed',
  ],
  'private-chef-catering': [
    'Local / African Menu',
    'Continental Fine Dining',
    'Dietary / Vegan Options',
    'Grocery Sourcing',
    'Full Table Plating',
    'Waitstaff Needed',
  ],
  'event-photography': [
    'Candid Coverage',
    'Drone Aerials',
    'Short Highlight Film',
    'Same-Night Teasers',
    'Formal Portraits',
  ],
  'makeup-hair-grooming': [
    'Soft Glam',
    'Bridal / Red Carpet',
    'Hair Styling / Wig',
    'Luxury Barber Fade',
    'Early Morning Call',
  ],
  'event-decor-planning': [
    'Floral Backdrop',
    'Balloon Styling',
    'Ambient Lighting',
    'Full Vendor Coordination',
    'Proposal Setup',
  ],
  'personal-fitness': [
    'Weight Loss & HIIT',
    'Strength Training',
    'Mobility & Core',
    'Home Visit Setup',
    'Nutrition Guidance',
  ],
  'vip-chauffeur': [
    'Airport Flight Tracking',
    'Executive SUV',
    'Return Transfer',
    'Multi-Stop Standby',
    'VIP Meet & Greet',
  ],
  'home-repairs-tech': [
    'AC Not Cooling / Service',
    'Electrical Fault / Wiring',
    'Pipe Leak / Plumbing',
    'Solar / Inverter Check',
    'Smart Home / CCTV',
  ],
  'handyman-home-repairs': [
    'TV Wall Mounting',
    'Door Locks & Hinges',
    'Furniture Assembly',
    'Cabinets & Shelving',
    'Curtain Rods / Mirrors',
    'Silicone / Sealing',
  ],
  'interior-painting': [
    'Full Apartment Refresh',
    'Accent Feature Wall',
    'Crack Filling / Prep',
    'Ceiling & Trim',
    'Damp Treatment',
    'Color Advice',
  ],
};

export function getDutyChipsForService(slug: string, categoryGroup: CategoryGroupId): string[] {
  if (SERVICE_DUTY_CHIPS[slug]) return SERVICE_DUTY_CHIPS[slug];
  if (categoryGroup === 'trades') {
    return ['Inspection & Diagnosis', 'Repair / Replacement', 'New Installation', 'Urgent Leak / Safety'];
  }
  if (categoryGroup === 'home_care') {
    return ['ID Verified Priority', 'Flexible Hours', 'Experience With Kids', 'Clear Communication'];
  }
  return ['On-Time Priority', 'Portfolio Match', 'Direct Communication'];
}

export interface ServiceMatchPreferences {
  category_group: CategoryGroupId;
  preferred_gender: 'female' | 'male' | 'any';
  preferred_age_range?: string;
  service_arrangement?: string;
  service_arrangement_label?: string;
  experience_level?: string;
  preferred_languages?: string[];
  special_duties?: string[];
  property_type?: string;
  turnaround_speed?: string;
  urgency?: 'standard' | 'express';
  reference_url?: string;
  custom_brief?: string;
}

export function buildPreferenceSummaryChips(
  prefs?: ServiceMatchPreferences | Record<string, any> | null
): string[] {
  if (!prefs || typeof prefs !== 'object') return [];
  const chips: string[] = [];

  if (prefs.preferred_gender === 'female') chips.push('👩 Female');
  else if (prefs.preferred_gender === 'male') chips.push('👨 Male');
  else if (prefs.preferred_gender === 'any') chips.push('✨ No Gender Preference');

  if (prefs.preferred_age_range && prefs.preferred_age_range !== 'Any Age') {
    chips.push(String(prefs.preferred_age_range));
  }
  if (prefs.service_arrangement_label) {
    chips.push(String(prefs.service_arrangement_label));
  }
  if (prefs.property_type) {
    chips.push(String(prefs.property_type));
  }
  if (prefs.turnaround_speed) {
    chips.push(String(prefs.turnaround_speed));
  }
  if (prefs.experience_level) {
    const exp = EXPERIENCE_LEVEL_OPTIONS.find((e) => e.id === prefs.experience_level);
    if (exp) chips.push(exp.label);
  }
  if (prefs.urgency === 'express') {
    chips.push('⚡ Express Priority');
  }
  if (Array.isArray(prefs.preferred_languages) && prefs.preferred_languages.length > 0) {
    chips.push(prefs.preferred_languages.join(', '));
  }
  if (Array.isArray(prefs.special_duties)) {
    for (const d of prefs.special_duties.slice(0, 4)) {
      if (d) chips.push(String(d));
    }
  }
  return chips;
}
