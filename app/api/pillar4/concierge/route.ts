import { NextResponse } from 'next/server';
import { SEED_SERVICES } from '@/lib/pillar4/seedData';
import {
  assertNotSuspendedForPillar,
  getServiceRoleClient,
  tryGetAuthedUser,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';

const KEYWORDS: Record<string, string[]> = {
  'web-app-dev': ['website', 'web', 'app', 'landing', 'shopify', 'store', 'ecommerce', 'developer', 'software', 'saas', 'code'],
  'brand-logo-design': ['logo', 'brand', 'identity', 'flyer', 'banner', 'design', 'graphics', 'branding'],
  'social-media-ads': ['ads', 'social media', 'marketing', 'tiktok ads', 'facebook ads', 'instagram', 'followers', 'promo', 'growth'],
  'video-editing-reels': ['video edit', 'editing', 'reel', 'reels', 'tiktok edit', 'youtube edit', 'capcut', 'montage', 'film'],
  'copywriting-cv': ['cv', 'resume', 'linkedin', 'copy', 'copywriting', 'cover letter', 'sales page', 'writer', 'writing'],
  'virtual-assistant': ['assistant', 'va', 'admin', 'inbox', 'email', 'schedule', 'data entry', 'research', 'support'],
  'online-tutoring': ['tutor', 'teach', 'lesson', 'ielts', 'math', 'coding lesson', 'english', 'exam', 'study', 'french'],
  'ai-automation': ['ai', 'automation', 'chatbot', 'bot', 'zapier', 'make', 'n8n', 'workflow', 'whatsapp bot'],
  'home-office-cleaning': ['clean', 'cleaning', 'cleaner', 'maid', 'deep clean', 'housekeeping', 'apartment', 'office clean'],
  'event-photography': ['photo', 'photographer', 'photography', 'camera', 'shoot', 'wedding photo', 'videographer', 'drone'],
  'makeup-hair-grooming': ['makeup', 'mua', 'glam', 'hair', 'braid', 'wig', 'barber', 'haircut', 'grooming', 'beauty', 'bridal'],
  'private-chef-catering': ['chef', 'cook', 'catering', 'dinner', 'food', 'meal', 'private chef', 'buffet'],
  'home-repairs-tech': ['electric', 'electrician', 'plumber', 'plumbing', 'ac', 'air condition', 'repair', 'leak', 'handyman', 'fix', 'wiring'],
  'personal-fitness': ['fitness', 'trainer', 'gym', 'workout', 'weight loss', 'coach', 'boxing', 'yoga', 'body'],
  'vip-chauffeur': ['car', 'driver', 'chauffeur', 'airport', 'pickup', 'suv', 'transfer', 'ride', 'transport'],
  'event-decor-planning': ['decor', 'event', 'wedding', 'planner', 'planning', 'proposal', 'party', 'balloon', 'floral', 'gala'],
};

const CITY_COUNTRY_HINTS: { terms: string[]; code: string; name: string; city: string }[] = [
  { terms: ['accra', 'east legon', 'cantonments', 'spintex', 'tema', 'ghana'], code: 'GH', name: 'Ghana', city: 'Accra' },
  { terms: ['kumasi'], code: 'GH', name: 'Ghana', city: 'Kumasi' },
  { terms: ['lagos', 'lekki', 'vi ', 'victoria island', 'ikeja', 'nigeria'], code: 'NG', name: 'Nigeria', city: 'Lagos' },
  { terms: ['abuja'], code: 'NG', name: 'Nigeria', city: 'Abuja' },
  { terms: ['london', 'uk', 'england', 'britain'], code: 'GB', name: 'United Kingdom', city: 'London' },
  { terms: ['new york', 'nyc'], code: 'US', name: 'United States', city: 'New York' },
  { terms: ['atlanta'], code: 'US', name: 'United States', city: 'Atlanta' },
  { terms: ['toronto', 'canada'], code: 'CA', name: 'Canada', city: 'Toronto' },
  { terms: ['dubai', 'uae'], code: 'AE', name: 'United Arab Emirates', city: 'Dubai' },
  { terms: ['nairobi', 'kenya'], code: 'KE', name: 'Kenya', city: 'Nairobi' },
  { terms: ['johannesburg', 'cape town', 'south africa'], code: 'ZA', name: 'South Africa', city: 'Johannesburg' },
];

export async function POST(request: Request) {
  try {
    const admin = getServiceRoleClient();
    const user = await tryGetAuthedUser(request, admin);
    if (user?.id) {
      const susp = await assertNotSuspendedForPillar(admin, user.id, 'pillar4');
      if (susp.blocked && susp.response) return susp.response;
    }
  } catch {
    // Allow unauthenticated preview concierge when no service role / token is present
  }

  const body = await request.json().catch(() => ({}));
  const rawPrompt = String(body?.prompt || '').trim();
  if (!rawPrompt) {
    return NextResponse.json({ success: false, error: 'Describe what you need first.' }, { status: 400 });
  }

  const lower = rawPrompt.toLowerCase();

  // Score best matching service
  let bestSlug = 'web-app-dev';
  let bestScore = 0;
  for (const [slug, words] of Object.entries(KEYWORDS)) {
    let score = 0;
    for (const w of words) {
      if (lower.includes(w)) score += w.includes(' ') ? 3 : 2;
    }
    if (score > bestScore) {
      bestScore = score;
      bestSlug = slug;
    }
  }

  const svc = SEED_SERVICES.find((s) => s.slug === bestSlug) || SEED_SERVICES[0];

  // Detect preferred gender
  let preferred_gender: 'female' | 'male' | 'any' = 'any';
  if (/\b(female|woman|girl|lady|her)\b/.test(lower)) preferred_gender = 'female';
  else if (/\b(male|man|boy|guy|him)\b/.test(lower)) preferred_gender = 'male';

  // Detect tier hint
  let package_tier: 'standard' | 'pro' | 'vip' = 'pro';
  if (/\b(vip|urgent|express|luxury|same day|asap|premium)\b/.test(lower)) package_tier = 'vip';
  else if (/\b(basic|cheap|budget|simple|starter|standard)\b/.test(lower)) package_tier = 'standard';

  // Detect city/country hint
  let matchedCountry: { code: string; name: string; city: string } | null = null;
  for (const hint of CITY_COUNTRY_HINTS) {
    if (hint.terms.some((t) => lower.includes(t))) {
      matchedCountry = { code: hint.code, name: hint.name, city: hint.city };
      break;
    }
  }

  return NextResponse.json({
    success: true,
    match: {
      service_slug: svc.slug,
      service_title: svc.title,
      track: svc.track,
      package_tier,
      preferred_gender,
      country_code: matchedCountry?.code || null,
      country_name: matchedCountry?.name || null,
      city: matchedCountry?.city || null,
      confidence: bestScore > 0 ? 'high' : 'suggested',
      reason: `Matched ${svc.title} (${svc.track === 'digital' ? 'Remote Worldwide' : 'In-Person Local'})${preferred_gender !== 'any' ? ` • ${preferred_gender} specialist` : ''}${matchedCountry ? ` • ${matchedCountry.city}, ${matchedCountry.name}` : ''}.`,
    },
  });
}
