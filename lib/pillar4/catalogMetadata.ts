import { createClient } from '@supabase/supabase-js';
import { SEED_SERVICES } from '@/lib/pillar4/seedData';

export interface SeoServiceSummary {
  slug: string;
  title: string;
  description: string;
  category: string;
  category_group?: string;
  track: 'digital' | 'in_person';
  updated_at?: string | null;
}

const SLUG_PATTERN = /^[a-z0-9-]+$/;

const FALLBACK_SERVICES: SeoServiceSummary[] = SEED_SERVICES.map((svc) => ({
  slug: svc.slug,
  title: svc.title,
  description: svc.description,
  category: svc.category,
  category_group: svc.category_group,
  track: svc.track,
  updated_at: null,
}));

function normalizeTrack(value: unknown): 'digital' | 'in_person' {
  return value === 'in_person' ? 'in_person' : 'digital';
}

export async function getActiveServicesForSeo(): Promise<SeoServiceSummary[]> {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY ||
    process.env.SUPABASE_SERVICE_KEY ||
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

  if (!url || !key) {
    return FALLBACK_SERVICES;
  }

  let timeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const client = createClient(url, key, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const queryPromise = client
      .from('service_catalog')
      .select('slug, title, description, category, category_group, track, updated_at')
      .eq('is_active', true)
      .order('sort_order', { ascending: true });

    const timeoutPromise = new Promise<{ data: null; error: Error }>((resolve) => {
      timeoutHandle = setTimeout(() => {
        resolve({ data: null, error: new Error('Catalog SEO lookup timed out') });
      }, 3000);
    });

    const { data, error } = await Promise.race([queryPromise, timeoutPromise]);

    if (error || !Array.isArray(data) || data.length === 0) {
      return FALLBACK_SERVICES;
    }

    const normalized = data
      .filter((row) => Boolean(row && typeof row === 'object'))
      .map((row) => ({
        slug: String(row.slug ?? '').trim(),
        title: String(row.title ?? '').trim(),
        description: String(row.description ?? '').trim(),
        category: String(row.category ?? 'General').trim(),
        category_group: typeof row.category_group === 'string' ? row.category_group : undefined,
        track: normalizeTrack(row.track),
        updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
      }))
      .filter((row) => SLUG_PATTERN.test(row.slug) && row.title.length > 0 && row.description.length > 0);

    return normalized.length > 0 ? normalized : FALLBACK_SERVICES;
  } catch {
    return FALLBACK_SERVICES;
  } finally {
    if (timeoutHandle) {
      clearTimeout(timeoutHandle);
    }
  }
}

export async function getServiceForSeoBySlug(slug: string): Promise<SeoServiceSummary | null> {
  const cleanSlug = String(slug || '').trim().toLowerCase();
  if (!SLUG_PATTERN.test(cleanSlug)) {
    return null;
  }

  const services = await getActiveServicesForSeo();
  return services.find((svc) => svc.slug === cleanSlug) || FALLBACK_SERVICES.find((svc) => svc.slug === cleanSlug) || null;
}
