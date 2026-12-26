// Resumable AI Persona Portrait Generator supporting:
//   - 'auto' (Cloudflare Workers AI FLUX.1 [schnell] Free First -> Magic Hour)
//   - 'cloudflare' (Cloudflare FLUX.1 [schnell] 4-step $0 free daily tier)
//   - 'magic_hour' (Magic Hour API)
// Also provides 1-Tap `syncUploadedBucketPersonaPhotos` for manual bucket drops.
// Every generated portrait is stored as WebP in `profile-photos/personas/<id>/1.webp`
// (R2-ready via lib/media-storage.ts) and immediately flips `persona_is_ready = true`.

import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { buildPersonaRoster } from '../../ai/persona/roster';
import { calcAge } from '../../ageTier';
import {
  cfGenerateImage,
  getCloudflareDailyNeuronStats,
  isCloudflareAiConfigured,
} from '../../cloudflare-ai';
import { uploadMediaObject } from '../../media-storage';

const PRIORITY_SEED_KEYS = ['P265', 'P292', 'P351', 'P368', 'P379', 'P392'];
const BUNDLED_FLAGSHIP_KEYS = new Set([
  'P002', 'P005', 'P013', 'P020', 'P021', 'P026',
  'P096', 'P097', 'P133', 'P156', 'P201', 'P226',
]);
const MAGIC_HOUR_BASE = 'https://api.magichour.ai/v1';

export type PortraitProviderMode = 'auto' | 'cloudflare' | 'magic_hour';

export interface PhotoBatchResult {
  ok: boolean;
  providerMode: PortraitProviderMode;
  processed: number;
  succeeded: number;
  failed: number;
  remaining: number;
  stoppedReason?: string;
  friendlyMessage?: string;
  error?: string;
  dailyNeurons?: {
    day: string;
    estimatedNeurons: number;
    portraitsGenerated: number;
    textRequests: number;
    dailyFreeLimit: number;
    remainingNeurons: number;
  };
  items: Array<{
    seedKey: string;
    status: 'ready' | 'error';
    provider?: string;
    detail?: string;
  }>;
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

function stableSeedFromString(input: string): number {
  let h = 2166136261;
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return Math.abs(h >>> 0) % 2147483640;
}

const NATURAL_SETTINGS = [
  'outside a sunny neighborhood coffee shop, soft natural daylight',
  'walking along a lively city sidewalk in warm golden afternoon light',
  'sitting near a bright sunlit cafe window, relaxed natural expression',
  'outdoors at a weekend waterfront promenade with soft natural bokeh',
  'in a sunlit modern apartment balcony with natural warm lighting',
  'at an outdoor courtyard brunch table, candid handheld phone camera photo',
  'near leafy city street trees in late afternoon sunlight',
  'in a warm minimalist lounge with soft window light',
];

const CASUAL_OUTFITS_F = [
  'casual linen shirt and delicate gold hoop earrings',
  'simple ribbed cotton top and light denim jacket',
  'relaxed sundress with subtle jewelry',
  'stylish casual streetwear hoodie and hoop earrings',
  'smart-casual blazer over a plain tee',
  'breezy summer blouse and minimal necklace',
];

const CASUAL_OUTFITS_M = [
  'clean fitted crewneck t-shirt and subtle watch',
  'casual open overshirt layered over a white tee',
  'relaxed linen button-down shirt',
  'smart-casual polo shirt outdoors',
  'minimalist casual bomber jacket',
  'clean cotton henley shirt in natural light',
];

function buildCandidSmartphonePortraitPrompt(
  row: any,
  rosterSpec?: { photoPrompt?: string; gender?: string; age?: number; city?: string; countryName?: string; ethnicityGroup?: string }
): string {
  const genderRaw = String(row.gender || rosterSpec?.gender || 'female').toLowerCase();
  const isFemale = genderRaw === 'female' || genderRaw === 'woman';
  const genderWord = isFemale ? 'woman' : 'man';

  const derivedAge =
    calcAge(row.date_of_birth) ??
    rosterSpec?.age ??
    24;
  const safeAge = Math.max(19, Math.min(44, derivedAge));

  const city = String(row.city || rosterSpec?.city || '').trim();
  const country = String(row.country_name || rosterSpec?.countryName || '').trim();
  const locationText = [city, country].filter(Boolean).join(', ') || 'a vibrant modern city';

  const ethGroup = String(row.persona_ethnicity_group || rosterSpec?.ethnicityGroup || '').toLowerCase();
  let ethnicityDesc = 'authentic everyday';
  if (ethGroup.includes('black') || ethGroup.includes('ghana') || ethGroup.includes('africa') || country === 'Ghana' || country === 'Nigeria' || country === 'Kenya' || country === 'South Africa') {
    ethnicityDesc = country === 'Ghana' ? 'Ghanaian West African' : 'Black African / diaspora';
  } else if (ethGroup.includes('asian') || ['Japan', 'South Korea', 'Singapore', 'Philippines', 'Thailand', 'India', 'Malaysia', 'Vietnam'].includes(country)) {
    ethnicityDesc = country ? `${country} East/South Asian` : 'Asian';
  } else if (ethGroup.includes('white') || ethGroup.includes('euro')) {
    ethnicityDesc = country ? `${country} European` : 'White European';
  } else if (ethGroup.includes('latino') || ethGroup.includes('hispanic')) {
    ethnicityDesc = 'Latin American';
  } else if (ethGroup.includes('middle') || ethGroup.includes('arab')) {
    ethnicityDesc = 'Middle Eastern';
  }

  const seedNum = stableSeedFromString(String(row.id || row.persona_seed_key || 'hp'));
  const setting = NATURAL_SETTINGS[seedNum % NATURAL_SETTINGS.length];
  const outfit = isFemale
    ? CASUAL_OUTFITS_F[seedNum % CASUAL_OUTFITS_F.length]
    : CASUAL_OUTFITS_M[seedNum % CASUAL_OUTFITS_M.length];

  return `Authentic candid smartphone portrait photo of a real ${safeAge}-year-old ${ethnicityDesc} ${genderWord} from ${locationText}, wearing a ${outfit}, ${setting}. Natural candid smile looking at camera, realistic natural skin pores and hair texture, shot on iPhone 15 Pro rear portrait camera, shallow depth of field, true-to-life candid social profile photo, zero studio glamour retouching, no cartoon, no plastic skin, no CGI, no text or watermarks.`;
}

async function generateViaMagicHour(
  apiKey: string,
  model: string,
  seedKey: string,
  prompt: string
): Promise<{ ok: boolean; buffer?: Buffer; stoppedReason?: string; detail?: string }> {
  const createRes = await fetch(`${MAGIC_HOUR_BASE}/ai-image-generator`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: seedKey,
      image_count: 1,
      model,
      aspect_ratio: '1:1',
      resolution: '1k',
      style: { prompt, tool: 'general' },
    }),
    signal: AbortSignal.timeout(20000),
  });

  if (createRes.status === 402) {
    return { ok: false, stoppedReason: 'insufficient_credits', detail: 'Insufficient Magic Hour credits (402)' };
  }
  if (createRes.status === 429) {
    return { ok: false, stoppedReason: 'rate_limited', detail: 'Magic Hour rate limited (429)' };
  }
  if (!createRes.ok) {
    const bodyTxt = await createRes.text().catch(() => '');
    return { ok: false, detail: `Magic Hour HTTP ${createRes.status}: ${bodyTxt.slice(0, 120)}` };
  }

  const created = await createRes.json();
  const projectId = created?.id;
  if (!projectId) return { ok: false, detail: 'No project id returned' };

  let downloadUrl: string | null = null;
  let pollError: string | null = null;
  for (let attempt = 0; attempt < 30; attempt++) {
    await sleep(2000);
    const pollRes = await fetch(`${MAGIC_HOUR_BASE}/image-projects/${projectId}`, {
      headers: { Authorization: `Bearer ${apiKey}` },
    });
    if (!pollRes.ok) {
      if (pollRes.status === 429) {
        return { ok: false, stoppedReason: 'rate_limited', detail: 'Rate limited during poll (429)' };
      }
      continue;
    }
    const pollData = await pollRes.json();
    if (pollData?.status === 'complete') {
      downloadUrl = pollData?.downloads?.[0]?.url || null;
      break;
    }
    if (pollData?.status === 'error' || pollData?.status === 'canceled') {
      pollError = pollData?.error?.message || `Render ${pollData?.status}`;
      break;
    }
  }

  if (!downloadUrl) {
    return { ok: false, detail: pollError || 'Render timed out' };
  }

  const imgRes = await fetch(downloadUrl);
  if (!imgRes.ok) {
    return { ok: false, detail: `Download failed (${imgRes.status})` };
  }
  const rawBuf = Buffer.from(await imgRes.arrayBuffer());
  const webpBuf = await sharp(rawBuf)
    .resize({ width: 900, withoutEnlargement: true })
    .webp({ quality: 84 })
    .toBuffer();

  return { ok: true, buffer: webpBuf };
}

export async function generatePersonaPhotosBatch(
  admin: SupabaseClient,
  opts: {
    limit?: number;
    provider?: PortraitProviderMode;
    model?: string;
    flagshipDir?: string;
  } = {}
): Promise<PhotoBatchResult> {
  const providerMode: PortraitProviderMode = opts.provider || 'auto';
  const magicHourKey = process.env.MAGIC_HOUR_API_KEY?.trim() || '';
  const cfAvailable = isCloudflareAiConfigured();
  // Safe micro-batching (3-5 portraits per request) to prevent Vercel 504 timeouts
  const defaultLimit = providerMode === 'magic_hour' ? 3 : 4;
  const maxAllowed = providerMode === 'magic_hour' ? 6 : 5;
  const limit = Math.max(1, Math.min(opts.limit ?? defaultLimit, maxAllowed));
  const model = (opts.model || process.env.MAGIC_HOUR_MODEL || 'z-image-turbo').trim();
  const flagshipDir = opts.flagshipDir || path.join(process.cwd(), 'public', 'personas', 'flagship');

  const { data: pendingAll, error: fetchErr } = await admin
    .from('profiles')
    .select(
      'id, persona_seed_key, persona_is_ready, persona_ethnicity_group, gender, date_of_birth, city, country_name'
    )
    .eq('persona_kind', 'groq_ai')
    .eq('persona_is_ready', false)
    .order('persona_seed_key', { ascending: true })
    .limit(500);

  if (fetchErr) {
    return {
      ok: false,
      providerMode,
      processed: 0,
      succeeded: 0,
      failed: 0,
      remaining: 0,
      error: fetchErr.message,
      items: [],
    };
  }

  const allPending = pendingAll || [];
  if (allPending.length === 0) {
    const dailyNeurons = await getCloudflareDailyNeuronStats(admin);
    return {
      ok: true,
      providerMode,
      processed: 0,
      succeeded: 0,
      failed: 0,
      remaining: 0,
      stoppedReason: 'all_ready',
      friendlyMessage: 'All 450 AI Persona portraits are ready and live in Explore, Search & Find!',
      dailyNeurons,
      items: [],
    };
  }

  const hasBundledFlagship = (key?: string | null) =>
    Boolean(key && BUNDLED_FLAGSHIP_KEYS.has(String(key)));
  const priorityRank = (key?: string | null) => {
    if (hasBundledFlagship(key)) return -1;
    const idx = PRIORITY_SEED_KEYS.indexOf(String(key || ''));
    return idx === -1 ? 999 : idx;
  };
  const ordered = [...allPending].sort((a, b) => {
    const pa = priorityRank(a.persona_seed_key);
    const pb = priorityRank(b.persona_seed_key);
    if (pa !== pb) return pa - pb;
    return String(a.persona_seed_key || a.id).localeCompare(String(b.persona_seed_key || b.id));
  });

  const batch = ordered.slice(0, limit);
  const rosterMap = new Map(buildPersonaRoster().map((p) => [p.seedKey, p]));

  let succeeded = 0;
  let failed = 0;
  let stoppedReason: string | undefined;
  let friendlyMessage: string | undefined;
  let magicHourExhausted = false;
  const items: PhotoBatchResult['items'] = [];

  for (const row of batch) {
    const seedKey = String(row.persona_seed_key || row.id.slice(0, 8));
    const spec = rosterMap.get(seedKey);

    // Step 1: Upload bundled flagship portrait first if available ($0, instant)
    if (hasBundledFlagship(seedKey)) {
      try {
        const baseSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://horpal.com').replace(/\/$/, '');
        const localFlagshipPath = path.join(flagshipDir, `${seedKey}-1.webp`);
        let fileBuf: Buffer | null = null;
        if (fs.existsSync(/*turbopackIgnore: true*/ localFlagshipPath)) {
          fileBuf = fs.readFileSync(/*turbopackIgnore: true*/ localFlagshipPath);
        } else {
          const remoteRes = await fetch(`${baseSiteUrl}/personas/flagship/${seedKey}-1.webp`);
          if (remoteRes.ok) fileBuf = Buffer.from(await remoteRes.arrayBuffer());
        }
        let publicUrl: string | null = null;
        if (fileBuf) {
          const uploaded = await uploadMediaObject(admin, {
            bucket: 'profile-photos',
            path: `personas/${row.id}/1.webp`,
            body: fileBuf,
            contentType: 'image/webp',
          });
          if (uploaded.ok && uploaded.publicUrl) publicUrl = uploaded.publicUrl;
        }
        if (!publicUrl) publicUrl = `${baseSiteUrl}/personas/flagship/${seedKey}-1.webp`;

        const { error: updErr } = await admin
          .from('profiles')
          .update({
            profile_photos: [publicUrl],
            publicImages: [publicUrl],
            profile_images: [publicUrl],
            avatar_url: publicUrl,
            persona_is_ready: true,
          })
          .eq('id', row.id);

        if (!updErr) {
          succeeded += 1;
          items.push({ seedKey, status: 'ready', provider: 'bundled_flagship' });
          continue;
        }
      } catch {
        /* fall through to AI generation */
      }
    }

    const prompt = buildCandidSmartphonePortraitPrompt(row, spec);

    let imageBuffer: Buffer | null = null;
    let imageContentType = 'image/webp';
    let imageExtension = 'webp';
    let usedProvider = '';
    let lastError = '';

    // Provider strategy:
    // - 'auto': Cloudflare FLUX.1 Free FIRST -> Magic Hour fallback
    // - 'cloudflare': Cloudflare FLUX.1 Free ONLY
    // - 'magic_hour': Magic Hour FIRST -> if insufficient credits, notify (or caller can use Auto)
    const tryCloudflareFirst = providerMode === 'auto' || providerMode === 'cloudflare';

    if (tryCloudflareFirst) {
      if (!cfAvailable) {
        if (providerMode === 'cloudflare') {
          stoppedReason = 'missing_cloudflare_credentials';
          friendlyMessage =
            'CLOUDFLARE_ACCOUNT_ID and CLOUDFLARE_API_TOKEN are not configured in Vercel environment variables yet.';
          failed += 1;
          items.push({ seedKey, status: 'error', detail: friendlyMessage });
          break;
        }
      } else {
        const cfRes = await cfGenerateImage({
          prompt,
          steps: 4,
          outputFormat: 'webp',
          width: 900,
          adminClient: admin,
        });

        if (cfRes.ok && cfRes.buffer) {
          imageBuffer = cfRes.buffer;
          imageContentType = cfRes.contentType || 'image/webp';
          imageExtension =
            cfRes.extension || (imageContentType === 'image/jpeg' ? 'jpg' : 'webp');
          usedProvider = 'cloudflare_flux';
        } else if (cfRes.quotaExceeded || cfRes.rateLimited) {
          // If Auto and Magic Hour has key + hasn't run out, try Magic Hour; otherwise pause cleanly!
          if (providerMode === 'auto' && magicHourKey && !magicHourExhausted) {
            const mh = await generateViaMagicHour(magicHourKey, model, seedKey, prompt);
            if (mh.ok && mh.buffer) {
              imageBuffer = mh.buffer;
              imageContentType = 'image/webp';
              imageExtension = 'webp';
              usedProvider = 'magic_hour';
            } else {
              if (mh.stoppedReason === 'insufficient_credits') magicHourExhausted = true;
              stoppedReason = 'daily_quota_reached';
              friendlyMessage =
                'Daily free quota reached (~200 portraits done today!) — tap Resume after 00:00 UTC to finish the rest for $0!';
              failed += 1;
              items.push({ seedKey, status: 'error', detail: friendlyMessage });
              break;
            }
          } else {
            stoppedReason = 'daily_quota_reached';
            friendlyMessage =
              'Daily free quota reached (~200 portraits done today!) — tap Resume after 00:00 UTC to finish the rest for $0!';
            failed += 1;
            items.push({ seedKey, status: 'error', detail: friendlyMessage });
            break;
          }
        } else {
          lastError = cfRes.error || 'Cloudflare image error';
          if (providerMode === 'cloudflare') {
            failed += 1;
            items.push({ seedKey, status: 'error', detail: lastError });
            continue;
          }
        }
      }
    }

    // Magic Hour path (explicit 'magic_hour' OR fallback from 'auto' when CF unavailable)
    if (!imageBuffer && (providerMode === 'magic_hour' || (providerMode === 'auto' && !cfAvailable))) {
      if (!magicHourKey) {
        if (cfAvailable) {
          const cfFallback = await cfGenerateImage({
            prompt,
            steps: 4,
            outputFormat: 'webp',
            width: 900,
            adminClient: admin,
          });
          if (cfFallback.ok && cfFallback.buffer) {
            imageBuffer = cfFallback.buffer;
            imageContentType = cfFallback.contentType || 'image/webp';
            imageExtension =
              cfFallback.extension || (imageContentType === 'image/jpeg' ? 'jpg' : 'webp');
            usedProvider = 'cloudflare_flux';
          } else if (cfFallback.error) {
            lastError = cfFallback.error;
          }
        }
        if (!imageBuffer) {
          stoppedReason = 'missing_api_key';
          friendlyMessage = 'No active portrait generation key is configured.';
          failed += 1;
          items.push({ seedKey, status: 'error', detail: friendlyMessage });
          break;
        }
      } else {
        const mh = await generateViaMagicHour(magicHourKey, model, seedKey, prompt);
        if (mh.ok && mh.buffer) {
          imageBuffer = mh.buffer;
          imageContentType = 'image/webp';
          imageExtension = 'webp';
          usedProvider = 'magic_hour';
        } else if (mh.stoppedReason === 'insufficient_credits') {
          magicHourExhausted = true;
          // Automatic failover to Cloudflare FLUX.1 Free whenever Magic Hour lacks credits!
          if (cfAvailable) {
            const cfFailover = await cfGenerateImage({
              prompt,
              steps: 4,
              outputFormat: 'webp',
              width: 900,
              adminClient: admin,
            });
            if (cfFailover.ok && cfFailover.buffer) {
              imageBuffer = cfFailover.buffer;
              imageContentType = cfFailover.contentType || 'image/webp';
              imageExtension =
                cfFailover.extension || (imageContentType === 'image/jpeg' ? 'jpg' : 'webp');
              usedProvider = 'cloudflare_flux_failover';
            } else if (cfFailover.quotaExceeded || cfFailover.rateLimited) {
              stoppedReason = 'daily_quota_reached';
              friendlyMessage =
                'Daily free quota reached (~200 portraits done today!) — tap Resume after 00:00 UTC to finish the rest for $0!';
              failed += 1;
              items.push({ seedKey, status: 'error', detail: friendlyMessage });
              break;
            }
          }
          if (!imageBuffer) {
            stoppedReason = 'insufficient_credits';
            friendlyMessage = 'Magic Hour credits exhausted — switch to Cloudflare FLUX.1 (Free) to continue for $0.';
            failed += 1;
            items.push({ seedKey, status: 'error', detail: mh.detail });
            break;
          }
        } else {
          failed += 1;
          items.push({ seedKey, status: 'error', detail: mh.detail || 'Magic Hour generation failed' });
          continue;
        }
      }
    }

    if (!imageBuffer) {
      failed += 1;
      items.push({ seedKey, status: 'error', detail: lastError || 'No portrait buffer produced' });
      continue;
    }

    // Upload permanently to Storage (R2 if configured, else Supabase Storage `profile-photos`)
    const storagePath = `personas/${row.id}/1.${imageExtension}`;
    const uploaded = await uploadMediaObject(admin, {
      bucket: 'profile-photos',
      path: storagePath,
      body: imageBuffer,
      contentType: imageContentType,
    });

    if (!uploaded.ok || !uploaded.publicUrl) {
      failed += 1;
      items.push({ seedKey, status: 'error', detail: uploaded.error || 'Storage upload failed' });
      continue;
    }

    const publicUrl = uploaded.publicUrl;
    const { error: updErr } = await admin
      .from('profiles')
      .update({
        profile_photos: [publicUrl],
        publicImages: [publicUrl],
        profile_images: [publicUrl],
        avatar_url: publicUrl,
        persona_is_ready: true,
      })
      .eq('id', row.id);

    if (updErr) {
      failed += 1;
      items.push({ seedKey, status: 'error', detail: updErr.message });
      continue;
    }

    succeeded += 1;
    items.push({ seedKey, status: 'ready', provider: usedProvider });
  }

  const dailyNeurons = await getCloudflareDailyNeuronStats(admin);

  return {
    ok: true,
    providerMode,
    processed: succeeded + failed,
    succeeded,
    failed,
    remaining: Math.max(0, allPending.length - succeeded),
    stoppedReason,
    friendlyMessage,
    dailyNeurons,
    items,
  };
}

/**
 * 1-Tap Sync Uploaded Bucket Photos helper:
 * Scans `profile-photos` bucket (`personas/` and `uploaded-personas/`) for images dropped manually
 * by the founder and binds them onto unready AI personas so they immediately flip `persona_is_ready = true`.
 */
export async function syncUploadedBucketPersonaPhotos(admin: SupabaseClient): Promise<{
  ok: boolean;
  linked: number;
  remaining: number;
  message: string;
}> {
  const { data: pending, error: pErr } = await admin
    .from('profiles')
    .select('id, persona_seed_key')
    .eq('persona_kind', 'groq_ai')
    .eq('persona_is_ready', false)
    .order('persona_seed_key', { ascending: true })
    .limit(500);

  if (pErr) {
    return { ok: false, linked: 0, remaining: 0, message: pErr.message };
  }

  const unready = pending || [];
  if (unready.length === 0) {
    return { ok: true, linked: 0, remaining: 0, message: 'All 450 AI personas already have ready photos!' };
  }

  const imageExtRe = /\.(webp|jpe?g|png)$/i;
  let linked = 0;

  // 1. Check direct `personas/<id>/` folders and `uploaded-personas/` pool
  const { data: poolFiles } = await admin.storage
    .from('profile-photos')
    .list('uploaded-personas', { limit: 500 });

  const poolQueue = (poolFiles || [])
    .filter((f) => f?.name && imageExtRe.test(f.name))
    .map((f) => `uploaded-personas/${f.name}`);

  for (const row of unready) {
    let matchedPath: string | null = null;

    // First check if a file already exists under personas/<row.id>/
    const { data: ownFiles } = await admin.storage
      .from('profile-photos')
      .list(`personas/${row.id}`, { limit: 5 });
    const ownImg = (ownFiles || []).find((f) => f?.name && imageExtRe.test(f.name));
    if (ownImg) {
      matchedPath = `personas/${row.id}/${ownImg.name}`;
    } else if (row.persona_seed_key) {
      // Check if an uploaded file matches the seedKey (e.g. P042.jpg / P042.webp)
      const bySeedIdx = poolQueue.findIndex((p) =>
        p.toLowerCase().includes(String(row.persona_seed_key).toLowerCase())
      );
      if (bySeedIdx >= 0) {
        matchedPath = poolQueue.splice(bySeedIdx, 1)[0];
      }
    }

    // Or assign next unallocated uploaded image from `uploaded-personas/`
    if (!matchedPath && poolQueue.length > 0) {
      matchedPath = poolQueue.shift() || null;
    }

    if (!matchedPath) continue;

    const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(matchedPath);
    if (!pub?.publicUrl) continue;

    const { error: updErr } = await admin
      .from('profiles')
      .update({
        profile_photos: [pub.publicUrl],
        publicImages: [pub.publicUrl],
        profile_images: [pub.publicUrl],
        avatar_url: pub.publicUrl,
        persona_is_ready: true,
      })
      .eq('id', row.id);

    if (!updErr) linked += 1;
  }

  const remaining = Math.max(0, unready.length - linked);
  return {
    ok: true,
    linked,
    remaining,
    message:
      linked > 0
        ? `Synced ${linked} uploaded bucket photo(s) live! ${remaining} persona(s) still remaining.`
        : `No unlinked photos found in profile-photos/uploaded-personas/ or personas/<id>/. Use "⚡ Generate Remaining Portraits Free (Cloudflare AI)" to generate all ${remaining} portraits automatically for $0!`,
  };
}
