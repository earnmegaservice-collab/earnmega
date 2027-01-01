import { NextResponse } from 'next/server';
import {
  applyTierDbFilter,
  formatDiscoveryCard,
  getViewerAgeTier,
  isCandidateEligibleForTier,
  loadAdultLocationUnlocks,
  normalizeHubsList,
  runDiscoveryProfileQuery,
  type EligibleCandidateResult,
} from '@/lib/pillar1/safeSpace';
import {
  SafeSpaceError,
  loadBlockedIds,
  loadMember,
  safeSpaceErrorResponse,
} from '@/lib/server/safeSpace';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function GET(request: Request) {
  try {
    const { admin, user, profile } = await loadMember(request, {
      requirePillar1: true,
      requireOnboarded: false,
    });

    const tier = getViewerAgeTier(profile);
    if (!tier) {
      throw new SafeSpaceError(
        403,
        'AGE_UNVERIFIED',
        'Please complete your date of birth in Global Chat setup first.'
      );
    }

    const url = new URL(request.url);
    const rawQ = String(url.searchParams.get('q') || '').trim();
    const limit = Math.max(1, Math.min(50, Number(url.searchParams.get('limit') || 30)));

    // Sanitize PostgREST filter syntax characters
    const cleanQ = rawQ.replace(/[,()%*\\]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!cleanQ) {
      return NextResponse.json({
        success: true,
        query: '',
        profiles: [],
        meta: { viewer_tier: tier, total: 0 },
      });
    }

    // IMPORTANT: Never chain two .or() calls on the same PostgREST query!
    // Apply text ilike search via .or() while keeping strict Safe-Space wall in SQL (teen) + JS (both).
    const [primaryRes, blocked, unlockMap] = await Promise.all([
      runDiscoveryProfileQuery(admin, (selectCols, includePersonaColumns) => {
        let q = admin
          .from('profiles')
          .select(selectCols)
          .neq('id', user.id)
          .eq('has_paid_global_chat', true)
          .or(
            `username.ilike.%${cleanQ}%,full_name.ilike.%${cleanQ}%,city.ilike.%${cleanQ}%,country_name.ilike.%${cleanQ}%`
          )
          .limit(300);

        if (tier === 'teen') {
          q = q.eq('age_tier', 'teen').not('is_bot', 'is', true);
          if (includePersonaColumns) q = q.is('persona_kind', null);
        }
        return q;
      }),
      loadBlockedIds(admin, user.id),
      loadAdultLocationUnlocks(admin, user.id, tier),
    ]);

    if (primaryRes.error) {
      console.error('[explore/search] query error:', primaryRes.error);
      throw new SafeSpaceError(500, 'DB_ERROR', 'Search is temporarily unavailable.');
    }

    const needle = cleanQ.toLowerCase();
    const seenIds = new Set<string>();
    const candidates: EligibleCandidateResult[] = [];

    for (const row of primaryRes.data || []) {
      try {
        const eligible = isCandidateEligibleForTier(row, profile, tier, blocked, {
          allowNoPhotoHumans: true,
        });
        if (eligible && !seenIds.has(eligible.raw.id)) {
          seenIds.add(eligible.raw.id);
          candidates.push(eligible);
        }
      } catch (rowErr: any) {
        console.warn('[explore/search] skipping malformed row:', (row as any)?.id, rowErr?.message);
      }
    }

    // If few text matches, also search hubs/interests/bio within the SAME strict Safe-Space tier
    if (candidates.length < limit) {
      const extraRes = await runDiscoveryProfileQuery(admin, (selectCols, includePersonaColumns) => {
        let q = admin
          .from('profiles')
          .select(selectCols)
          .neq('id', user.id)
          .eq('has_paid_global_chat', true)
          .limit(500);
        q = applyTierDbFilter(q, tier, { includePersonaColumns });
        return q;
      });
      if (!extraRes.error && Array.isArray(extraRes.data)) {
        for (const row of extraRes.data) {
          try {
            if (!row?.id || seenIds.has((row as any).id)) continue;
            const hubsAndInterests = normalizeHubsList(row);
            const bio = String((row as any).bio || '').toLowerCase();
            const hasMatch =
              hubsAndInterests.some((x) => x.toLowerCase().includes(needle)) ||
              bio.includes(needle);
            if (!hasMatch) continue;
            const eligible = isCandidateEligibleForTier(row, profile, tier, blocked, {
              allowNoPhotoHumans: true,
            });
            if (eligible) {
              seenIds.add(eligible.raw.id);
              candidates.push(eligible);
            }
          } catch (rowErr: any) {
            console.warn('[explore/search] interest row error:', (row as any)?.id, rowErr?.message);
          }
        }
      }
    }

    // Rank: exact/prefix username or full_name first, then contains, then city/country/interest
    const scored = candidates.map((item) => {
      const c = item.raw;
      const u = String(c.username || '').toLowerCase();
      const fn = String(c.full_name || '').toLowerCase();
      const city = String(c.city || '').toLowerCase();
      const country = String(c.country_name || '').toLowerCase();

      let score = 0;
      if (u === needle || fn === needle) score += 200;
      else if (u.startsWith(needle) || fn.startsWith(needle)) score += 140;
      else if (u.includes(needle) || fn.includes(needle)) score += 100;
      else if (country.includes(needle) || city.includes(needle)) score += 60;
      else score += 30;

      const isExactOrPrefix = u === needle || fn === needle || u.startsWith(needle) || fn.startsWith(needle);
      const isHuman = !c.persona_kind && c.is_bot !== true;
      const personaKind = String(c.persona_kind || '').toLowerCase();
      if (item.spotlightActive) score += 25;
      if (isHuman) score += 28;
      else if (tier === 'adult') {
        if (personaKind === 'cf_bucket') score += isExactOrPrefix ? 12 : 42;
        else if (personaKind === 'admin_relay') score += isExactOrPrefix ? 6 : 8;
        else if (personaKind === 'groq_ai') score += isExactOrPrefix ? 4 : 2;
      }
      if (item.hasPhoto) score += 16;
      if (item.activeNow) score += 15;
      if (item.faceVerified) score += 12;
      if (item.distanceScope === 'country') score += 8;

      return { item, score };
    });

    scored.sort((a, b) => b.score - a.score);
    const profiles: any[] = [];
    for (const { item } of scored.slice(0, limit)) {
      try {
        profiles.push(formatDiscoveryCard(item, tier, unlockMap));
      } catch (fmtErr: any) {
        console.warn('[explore/search] card format error:', item.raw?.id, fmtErr?.message);
      }
    }

    return NextResponse.json({
      success: true,
      query: rawQ,
      profiles,
      meta: {
        viewer_tier: tier,
        total: scored.length,
      },
    });
  } catch (err) {
    return safeSpaceErrorResponse(err);
  }
}
