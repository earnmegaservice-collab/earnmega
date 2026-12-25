// Anti-fraud URL canonicalization & automated scoring for HorPal Viral Creator Bounty (GH₵ 20,000)

export type BountyPlatform = 'tiktok' | 'instagram' | 'youtube' | 'facebook' | 'x';

export const ALLOWED_PLATFORMS: BountyPlatform[] = [
  'tiktok',
  'instagram',
  'youtube',
  'facebook',
  'x',
];

const PLATFORM_HOSTS: Record<BountyPlatform, string[]> = {
  tiktok: ['tiktok.com', 'vm.tiktok.com', 'vt.tiktok.com', 'm.tiktok.com'],
  instagram: ['instagram.com', 'instagr.am'],
  youtube: ['youtube.com', 'youtu.be', 'm.youtube.com'],
  facebook: ['facebook.com', 'fb.watch', 'm.facebook.com'],
  x: ['x.com', 'twitter.com', 'mobile.twitter.com'],
};

const TRACKING_PARAMS = [
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'si',
  'igsh',
  'igshid',
  's',
  't',
  'fbclid',
  'gclid',
  'ref',
  'ref_src',
  'ref_url',
  'feature',
  'share_app_id',
  'share_item_id',
  'is_from_webapp',
  'sender_device',
  'web_id',
  '_r',
  '_d',
  'checksum',
];

export function canonicalizeVideoUrl(
  platform: BountyPlatform,
  rawUrl: string
): { ok: true; canonicalUrl: string; cleanUrl: string } | { ok: false; error: string } {
  let parsed: URL;
  try {
    const trimmed = String(rawUrl || '').trim();
    if (!trimmed) return { ok: false, error: 'Please paste the public link to your video.' };
    parsed = new URL(trimmed.startsWith('http') ? trimmed : `https://${trimmed}`);
  } catch {
    return { ok: false, error: 'Invalid video URL. Paste the full link (starting with https://).' };
  }

  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return { ok: false, error: 'Video link must use https://' };
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
  const validHosts = PLATFORM_HOSTS[platform] || [];
  if (!validHosts.some((h) => host === h || host.endsWith(`.${h}`))) {
    return {
      ok: false,
      error: `That link does not appear to be from ${platform.toUpperCase()}. Please check the selected platform.`,
    };
  }

  // Strip tracking query params
  for (const p of TRACKING_PARAMS) {
    parsed.searchParams.delete(p);
  }

  // Special normalization for YouTube watch/shorts/youtu.be
  let normalizedHost = host;
  let normalizedPath = parsed.pathname.replace(/\/+$/, '');

  if (platform === 'youtube') {
    let videoId: string | null = null;
    if (host === 'youtu.be') {
      videoId = normalizedPath.slice(1).split('/')[0] || null;
    } else if (normalizedPath.startsWith('/shorts/')) {
      videoId = normalizedPath.split('/')[2] || null;
    } else if (normalizedPath === '/watch') {
      videoId = parsed.searchParams.get('v');
    }
    if (videoId) {
      return {
        ok: true,
        cleanUrl: parsed.toString(),
        canonicalUrl: `youtube.com/watch?v=${videoId}`,
      };
    }
  }

  if (platform === 'x' && (host === 'twitter.com' || host === 'mobile.twitter.com')) {
    normalizedHost = 'x.com';
  }
  if (platform === 'tiktok' && host === 'm.tiktok.com') {
    normalizedHost = 'tiktok.com';
  }
  if (platform === 'facebook' && host === 'm.facebook.com') {
    normalizedHost = 'facebook.com';
  }

  const remainingQuery = parsed.searchParams.toString();
  const canonicalUrl = `${normalizedHost}${normalizedPath.toLowerCase()}${
    remainingQuery ? `?${remainingQuery}` : ''
  }`;

  return {
    ok: true,
    cleanUrl: parsed.toString(),
    canonicalUrl,
  };
}

export interface FraudCheckInput {
  reportedViews: number;
  reportedLikes: number;
  reportedComments: number;
  videoPublishedAt?: string | null;
  ownershipCodeConfirmed: boolean;
  claimHandle: string;
  registeredHandle?: string | null;
}

export function computeFraudFlags(input: FraudCheckInput): {
  flags: string[];
  riskLevel: 'low' | 'medium' | 'high';
} {
  const flags: string[] = [];

  if (!input.ownershipCodeConfirmed) {
    flags.push('ownership_code_unconfirmed');
  }

  const views = Math.max(0, Number(input.reportedViews || 0));
  const likes = Math.max(0, Number(input.reportedLikes || 0));
  const comments = Math.max(0, Number(input.reportedComments || 0));

  if (views >= 100000) {
    const likeRatio = likes / views;
    if (likeRatio < 0.003) {
      flags.push(`low_engagement_ratio (${(likeRatio * 100).toFixed(2)}% likes/views)`);
    }
    if (comments < Math.max(10, Math.floor(views * 0.0001))) {
      flags.push('ultra_low_comments');
    }
  }

  if (input.videoPublishedAt) {
    const pubMs = new Date(input.videoPublishedAt).getTime();
    if (Number.isFinite(pubMs)) {
      const ageHours = (Date.now() - pubMs) / (1000 * 60 * 60);
      if (ageHours < 72) {
        flags.push(`video_under_72h (${Math.max(0, Math.round(ageHours))}h old)`);
      }
      if (pubMs > Date.now() + 86_400_000) {
        flags.push('future_publish_date');
      }
    }
  } else {
    flags.push('missing_publish_date');
  }

  if (input.registeredHandle) {
    const a = input.claimHandle.trim().toLowerCase().replace(/^@+/, '');
    const b = input.registeredHandle.trim().toLowerCase().replace(/^@+/, '');
    if (a && b && a !== b) {
      flags.push(`handle_mismatch (@${a} vs @${b})`);
    }
  }

  const riskLevel =
    flags.length >= 3 ? 'high' : flags.length >= 1 ? 'medium' : 'low';

  return { flags, riskLevel };
}

export function resolveMilestoneTier(views: number): {
  tier: '100k_badge' | '500k_spotlight' | '1m_grand_prize';
  rewardGhs: number;
  label: string;
} {
  if (views >= 1_000_000) {
    return {
      tier: '1m_grand_prize',
      rewardGhs: 20000,
      label: '1M+ Grand Cash Prize (GH₵ 20,000)',
    };
  }
  if (views >= 500_000) {
    return {
      tier: '500k_spotlight',
      rewardGhs: 0,
      label: '500K Spotlight + Free VIP Service Credit',
    };
  }
  return {
    tier: '100k_badge',
    rewardGhs: 0,
    label: '100K Verified Creator Badge',
  };
}
