import { NextResponse } from 'next/server';
import { z } from 'zod';
import { SEED_BUNDLES, SEED_SERVICES } from '@/lib/pillar4/seedData';
import {
  cfChatCompletion,
  isCloudflareAiConfigured,
  sanitizeWhiteLabelText,
} from '@/lib/cloudflare-ai';
import { checkRateLimit, getClientIp } from '@/lib/security/humanVerify';
import { getEdgeCountryCode } from '@/lib/geo';
import {
  assertNotSuspendedForPillar,
  getServiceRoleClient,
  tryGetAuthedUser,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

const MatchSchema = z.object({
  prompt: z.string().min(2).max(800),
  countryCode: z.string().max(4).optional(),
});

const KEYWORDS: Record<string, string[]> = {
  'web-app-dev': ['website', 'web', 'app', 'landing', 'shopify', 'store', 'ecommerce', 'developer', 'software', 'saas', 'shop'],
  'brand-logo-design': ['logo', 'brand', 'identity', 'flyer', 'banner', 'design', 'graphics', 'branding'],
  'social-media-ads': ['ads', 'social media', 'marketing', 'tiktok ads', 'facebook ads', 'instagram', 'promo', 'growth'],
  'video-editing-reels': ['video edit', 'editing', 'reel', 'reels', 'tiktok edit', 'youtube edit', 'capcut', 'montage'],
  'copywriting-cv': ['cv', 'resume', 'linkedin', 'copy', 'copywriting', 'cover letter', 'sales page', 'writer'],
  'virtual-assistant': ['assistant', 'va', 'admin', 'inbox', 'email', 'schedule', 'data entry', 'research'],
  'online-tutoring': ['tutor', 'teach', 'lesson', 'ielts', 'math', 'coding lesson', 'english', 'exam', 'study'],
  'ai-automation': ['ai', 'automation', 'chatbot', 'bot', 'zapier', 'workflow', 'whatsapp bot'],
  'nanny-childcare': ['nanny', 'babysitter', 'childcare', 'baby', 'toddler', 'kids', 'newborn', 'school run', 'au pair'],
  'house-help-domestic': ['house help', 'househelp', 'housekeeper', 'domestic', 'maid', 'live-in', 'live in', 'live-out', 'laundry', 'ironing'],
  'elderly-home-care': ['elderly', 'senior', 'caregiver', 'companion', 'aged', 'old parent', 'grandma', 'grandpa', 'nursing'],
  'home-office-cleaning': ['clean', 'cleaning', 'cleaner', 'deep clean', 'housekeeping', 'apartment', 'office clean'],
  'event-photography': ['photo', 'photographer', 'photography', 'camera', 'shoot', 'wedding photo', 'videographer', 'drone'],
  'makeup-hair-grooming': ['makeup', 'mua', 'glam', 'hair', 'braid', 'wig', 'barber', 'haircut', 'grooming', 'bridal'],
  'private-chef-catering': ['chef', 'cook', 'catering', 'dinner', 'food', 'meal', 'private chef', 'buffet'],
  'home-repairs-tech': ['electric', 'electrician', 'plumber', 'plumbing', 'ac', 'air condition', 'leak', 'wiring', 'solar'],
  'handyman-home-repairs': ['handyman', 'carpenter', 'carpentry', 'door', 'lock', 'tv mount', 'shelf', 'furniture', 'cabinet', 'repair', 'fix'],
  'interior-painting': ['paint', 'painter', 'painting', 'wall', 'repaint', 'interior paint', 'accent wall', 'ceiling'],
  'personal-fitness': ['fitness', 'trainer', 'gym', 'workout', 'weight loss', 'coach', 'boxing', 'yoga'],
  'vip-chauffeur': ['car', 'driver', 'chauffeur', 'airport', 'pickup', 'suv', 'transfer', 'ride'],
  'event-decor-planning': ['decor', 'event', 'wedding', 'planner', 'planning', 'proposal', 'party', 'balloon', 'floral'],
};

function deterministicMatch(rawPrompt: string) {
  const lower = rawPrompt.toLowerCase();
  const scored = SEED_SERVICES.map((svc) => {
    const words = KEYWORDS[svc.slug] || [];
    let score = 0;
    for (const w of words) {
      if (lower.includes(w)) score += w.includes(' ') ? 3 : 2;
    }
    return { svc, score };
  }).sort((a, b) => b.score - a.score);

  const topServices = scored
    .filter((s) => s.score > 0)
    .slice(0, 2)
    .map((s) => s.svc);
  const chosen = topServices.length > 0 ? topServices : [SEED_SERVICES[0]];

  // Check if any 15%-OFF Power Bundle matches multiple requested services
  const chosenSlugs = new Set(chosen.map((s) => s.slug));
  const matchedBundle =
    SEED_BUNDLES.find((b) => {
      const hits = b.included_service_slugs.filter((slug) => chosenSlugs.has(slug)).length;
      return hits >= 2 || (hits >= 1 && lower.includes('bundle'));
    }) || null;

  return { chosen, matchedBundle };
}

export async function POST(request: Request) {
  try {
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
    const ip = getClientIp(request);
    const rl = checkRateLimit(ip, 'pillar4_ai_match', 30, 10 * 60 * 1000);
    if (!rl.allowed) {
      return NextResponse.json(
        { success: false, error: `Too many requests. Please try again in ${rl.retryAfterSec}s.` },
        { status: 429 }
      );
    }

    const body = MatchSchema.parse(await request.json().catch(() => ({})));
    const edgeCountry = body.countryCode || getEdgeCountryCode(request.headers, 'GH');
    const fallback = deterministicMatch(body.prompt);

    let selectedSlugs = fallback.chosen.map((s) => s.slug);
    let selectedBundleSlug: string | null = fallback.matchedBundle?.slug || null;
    let packageTier: 'standard' | 'pro' | 'vip' = 'pro';
    let preferredGender: 'female' | 'male' | 'any' = 'any';
    let city: string | null = null;
    let countryCode = edgeCountry;
    let summaryReason = '';

    const lower = body.prompt.toLowerCase();
    if (/\b(female|woman|lady)\b/.test(lower)) preferredGender = 'female';
    else if (/\b(male|man|guy)\b/.test(lower)) preferredGender = 'male';
    if (/\b(vip|urgent|express|luxury|premium)\b/.test(lower)) packageTier = 'vip';
    else if (/\b(budget|starter|basic|standard|cheap)\b/.test(lower)) packageTier = 'standard';

    if (isCloudflareAiConfigured()) {
      const catalogSummary = SEED_SERVICES.map(
        (s) => `${s.slug}: ${s.title} (${s.track}, from GH₵${s.price_standard_ghs})`
      ).join('\n');
      const bundleSummary = SEED_BUNDLES.map(
        (b) => `${b.slug}: ${b.title} (includes ${b.included_service_slugs.join(' + ')}, ${b.discount_percent}% OFF, GH₵${b.bundle_price_ghs})`
      ).join('\n');

      let admin: any = null;
      try {
        admin = getServiceRoleClient();
      } catch {}

      const cfRes = await cfChatCompletion({
        systemPrompt: `You are HorPal Services AI Concierge Matcher. Match the customer's need to 1 or 2 exact services from our catalog, and ALSO recommend a 15%-OFF Power Bundle if their request spans multiple services in a bundle!
Services:
${catalogSummary}

Power Bundles (15% OFF):
${bundleSummary}

Return ONLY valid compact JSON:
{"serviceSlugs":["slug1"],"bundleSlug":null|"bundle-slug","packageTier":"standard"|"pro"|"vip","preferredGender":"any"|"female"|"male","city":null|"City","countryCode":"GH","reason":"1 crisp helpful sentence explaining the match and escrow PIN protection."}`,
        messages: [{ role: 'user', content: body.prompt }],
        maxTokens: 240,
        temperature: 0.25,
        timeoutMs: 14000,
        adminClient: admin,
      });

      if (cfRes.ok && cfRes.content) {
        try {
          const match = cfRes.content.match(/\{[\s\S]*\}/);
          if (match) {
            const parsed = JSON.parse(match[0]);
            const validSlugs = Array.isArray(parsed.serviceSlugs)
              ? parsed.serviceSlugs.filter((sl: string) =>
                  SEED_SERVICES.some((s) => s.slug === sl)
                )
              : [];
            if (validSlugs.length > 0) selectedSlugs = validSlugs.slice(0, 2);
            if (
              typeof parsed.bundleSlug === 'string' &&
              SEED_BUNDLES.some((b) => b.slug === parsed.bundleSlug)
            ) {
              selectedBundleSlug = parsed.bundleSlug;
            }
            if (['standard', 'pro', 'vip'].includes(parsed.packageTier)) {
              packageTier = parsed.packageTier;
            }
            if (['any', 'female', 'male'].includes(parsed.preferredGender)) {
              preferredGender = parsed.preferredGender;
            }
            if (typeof parsed.city === 'string' && parsed.city.trim()) {
              city = parsed.city.trim().slice(0, 60);
            }
            if (typeof parsed.countryCode === 'string' && /^[A-Z]{2}$/i.test(parsed.countryCode)) {
              countryCode = parsed.countryCode.toUpperCase();
            }
            if (typeof parsed.reason === 'string' && parsed.reason.trim()) {
              summaryReason = sanitizeWhiteLabelText(parsed.reason.trim());
            }
          }
        } catch {
          /* fall back to deterministic result */
        }
      }
    }

    const matchedServices = selectedSlugs
      .map((slug) => SEED_SERVICES.find((s) => s.slug === slug))
      .filter((s): s is (typeof SEED_SERVICES)[number] => Boolean(s));
    const primarySvc = matchedServices[0] || SEED_SERVICES[0];
    const matchedBundle = selectedBundleSlug
      ? SEED_BUNDLES.find((b) => b.slug === selectedBundleSlug) || null
      : null;

    const reason =
      summaryReason ||
      (matchedBundle
        ? `Best match: Save ${matchedBundle.discount_percent}% with the ${matchedBundle.title} bundle, protected by HorPal Escrow & 4-digit PINs.`
        : `Matched ${primarySvc.title} (${primarySvc.track === 'digital' ? 'Worldwide Remote' : 'Local In-Person'}) with Escrow & Free Re-Match protection.`);

    return NextResponse.json({
      success: true,
      match: {
        service_slug: primarySvc.slug,
        service_title: primarySvc.title,
        track: primarySvc.track,
        package_tier: packageTier,
        preferred_gender: preferredGender,
        country_code: countryCode,
        city,
        reason,
        services: matchedServices.map((s) => ({
          slug: s.slug,
          title: s.title,
          tagline: s.tagline,
          track: s.track,
          price_standard_ghs: s.price_standard_ghs,
          price_pro_ghs: s.price_pro_ghs,
          price_vip_ghs: s.price_vip_ghs,
          turnaround_label: s.turnaround_pro,
        })),
        bundle: matchedBundle
          ? {
              slug: matchedBundle.slug,
              title: matchedBundle.title,
              tagline: matchedBundle.subtitle,
              discount_pct: matchedBundle.discount_percent,
              bundle_price_ghs: matchedBundle.bundle_price_ghs,
              included_service_slugs: matchedBundle.included_service_slugs,
            }
          : null,
      },
    });
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.issues?.[0]?.message || 'Could not match service.' },
      { status: 400 }
    );
  }
}
