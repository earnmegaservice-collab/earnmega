// Wave B: Resumable Magic Hour AI Image Generator batch runner.
// Prioritizes the 6 remaining European/Asian flagships first, then fills the rest of the 450.
// Converts every output to optimized WebP in Supabase Storage `profile-photos/personas/<id>/1.webp`
// and flips `persona_is_ready = true` so blank-photo personas NEVER appear in Explore or Find.

import fs from 'fs';
import path from 'path';
import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { buildPersonaRoster } from '../../ai/persona/roster';

const PRIORITY_SEED_KEYS = ['P265', 'P292', 'P351', 'P368', 'P379', 'P392'];
const BUNDLED_FLAGSHIP_KEYS = new Set([
  'P002', 'P005', 'P013', 'P020', 'P021', 'P026',
  'P096', 'P097', 'P133', 'P156', 'P201', 'P226',
]);
const MAGIC_HOUR_BASE = 'https://api.magichour.ai/v1';

export interface PhotoBatchResult {
  ok: boolean;
  processed: number;
  succeeded: number;
  failed: number;
  remaining: number;
  stoppedReason?: string;
  error?: string;
  items: Array<{ seedKey: string; status: 'ready' | 'error'; detail?: string }>;
}

async function sleep(ms: number) {
  await new Promise((r) => setTimeout(r, ms));
}

export async function generatePersonaPhotosBatch(
  admin: SupabaseClient,
  opts: { limit?: number; model?: string; flagshipDir?: string } = {}
): Promise<PhotoBatchResult> {
  const apiKey = process.env.MAGIC_HOUR_API_KEY?.trim();
  const limit = Math.max(1, Math.min(opts.limit ?? 25, 100));
  const model = (opts.model || process.env.MAGIC_HOUR_MODEL || 'z-image-turbo').trim();
  const flagshipDir = opts.flagshipDir || path.join(process.cwd(), 'public', 'personas', 'flagship');

  const { data: pendingAll, error: fetchErr } = await admin
    .from('profiles')
    .select('id, persona_seed_key, persona_is_ready')
    .eq('persona_kind', 'groq_ai')
    .eq('persona_is_ready', false)
    .order('persona_seed_key', { ascending: true })
    .limit(500);

  if (fetchErr) {
    return {
      ok: false,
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
    return {
      ok: true,
      processed: 0,
      succeeded: 0,
      failed: 0,
      remaining: 0,
      stoppedReason: 'all_ready',
      items: [],
    };
  }

  // First prioritize bundled flagship WebP assets (instant, zero credits),
  // then the 6 remaining European/Asian flagships, then ascending seedKey.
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
    return String(a.persona_seed_key || '').localeCompare(String(b.persona_seed_key || ''));
  });

  const batch = ordered.slice(0, limit);
  const rosterMap = new Map(buildPersonaRoster().map((p) => [p.seedKey, p]));

  let succeeded = 0;
  let failed = 0;
  let stoppedReason: string | undefined;
  const items: PhotoBatchResult['items'] = [];

  for (const row of batch) {
    const seedKey = String(row.persona_seed_key || '');
    const spec = rosterMap.get(seedKey);
    if (!spec) {
      failed += 1;
      items.push({ seedKey, status: 'error', detail: 'Missing roster spec' });
      continue;
    }

    // Step 1: Upload bundled flagship portrait first if available
    if (hasBundledFlagship(seedKey)) {
      try {
        const baseSiteUrl = (process.env.NEXT_PUBLIC_SITE_URL || 'https://horpal.com').replace(/\/$/, '');
        const localFlagshipPath = path.join(flagshipDir, `${seedKey}-1.webp`);
        let fileBuf: Buffer | null = null;
        if (fs.existsSync(/*turbopackIgnore: true*/ localFlagshipPath)) {
          fileBuf = fs.readFileSync(/*turbopackIgnore: true*/ localFlagshipPath);
        } else {
          const remoteRes = await fetch(`${baseSiteUrl}/personas/flagship/${seedKey}-1.webp`);
          if (remoteRes.ok) {
            fileBuf = Buffer.from(await remoteRes.arrayBuffer());
          }
        }
        const storagePath = `personas/${row.id}/1.webp`;
        let publicUrl: string | null = null;
        if (fileBuf) {
          const { error: uploadErr } = await admin.storage
            .from('profile-photos')
            .upload(storagePath, fileBuf, {
              contentType: 'image/webp',
              upsert: true,
              cacheControl: '31536000',
            });
          if (!uploadErr) {
            const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(storagePath);
            publicUrl = pub?.publicUrl || null;
          }
        }
        if (!publicUrl) {
          publicUrl = `${baseSiteUrl}/personas/flagship/${seedKey}-1.webp`;
        }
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
          items.push({ seedKey, status: 'ready', detail: 'Bundled flagship uploaded' });
          continue;
        }
      } catch {
        /* fall through to Magic Hour */
      }
    }

    if (!apiKey) {
      stoppedReason = 'missing_api_key';
      failed += 1;
      items.push({ seedKey, status: 'error', detail: 'MAGIC_HOUR_API_KEY is not configured in environment.' });
      break;
    }

    try {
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
          style: {
            prompt: spec.photoPrompt,
            tool: 'general',
          },
        }),
      });

      if (createRes.status === 402) {
        stoppedReason = 'insufficient_credits';
        items.push({ seedKey, status: 'error', detail: 'Insufficient Magic Hour credits (402)' });
        failed += 1;
        break;
      }
      if (createRes.status === 429) {
        stoppedReason = 'rate_limited';
        items.push({ seedKey, status: 'error', detail: 'Rate limited (429)' });
        failed += 1;
        break;
      }
      if (!createRes.ok) {
        const bodyTxt = await createRes.text().catch(() => '');
        failed += 1;
        items.push({ seedKey, status: 'error', detail: `HTTP ${createRes.status}: ${bodyTxt.slice(0, 120)}` });
        continue;
      }

      const created = await createRes.json();
      const projectId = created?.id;
      if (!projectId) {
        failed += 1;
        items.push({ seedKey, status: 'error', detail: 'No project id returned' });
        continue;
      }

      // Poll until complete (max 90s)
      let downloadUrl: string | null = null;
      let pollError: string | null = null;
      for (let attempt = 0; attempt < 45; attempt++) {
        await sleep(2000);
        const pollRes = await fetch(`${MAGIC_HOUR_BASE}/image-projects/${projectId}`, {
          headers: { Authorization: `Bearer ${apiKey}` },
        });
        if (!pollRes.ok) {
          if (pollRes.status === 429) {
            stoppedReason = 'rate_limited';
            pollError = 'Rate limited during poll (429)';
            break;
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

      if (stoppedReason === 'rate_limited') {
        failed += 1;
        items.push({ seedKey, status: 'error', detail: pollError || 'Rate limited' });
        break;
      }
      if (!downloadUrl) {
        failed += 1;
        items.push({ seedKey, status: 'error', detail: pollError || 'Render timed out' });
        continue;
      }

      const imgRes = await fetch(downloadUrl);
      if (!imgRes.ok) {
        failed += 1;
        items.push({ seedKey, status: 'error', detail: `Download failed (${imgRes.status})` });
        continue;
      }
      const rawBuf = Buffer.from(await imgRes.arrayBuffer());
      const webpBuf = await sharp(rawBuf)
        .resize({ width: 900, withoutEnlargement: true })
        .webp({ quality: 84 })
        .toBuffer();

      const storagePath = `personas/${row.id}/1.webp`;
      const { error: uploadErr } = await admin.storage
        .from('profile-photos')
        .upload(storagePath, webpBuf, {
          contentType: 'image/webp',
          upsert: true,
          cacheControl: '31536000',
        });

      if (uploadErr) {
        failed += 1;
        items.push({ seedKey, status: 'error', detail: uploadErr.message });
        continue;
      }

      const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(storagePath);
      const publicUrl = pub?.publicUrl;
      if (!publicUrl) {
        failed += 1;
        items.push({ seedKey, status: 'error', detail: 'Missing public URL' });
        continue;
      }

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
      items.push({ seedKey, status: 'ready' });
    } catch (err: any) {
      failed += 1;
      items.push({ seedKey, status: 'error', detail: err?.message || 'Unexpected error' });
    }
  }

  return {
    ok: true,
    processed: succeeded + failed,
    succeeded,
    failed,
    remaining: Math.max(0, allPending.length - succeeded),
    stoppedReason,
    items,
  };
}
