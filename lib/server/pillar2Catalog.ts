// Server-only helpers for fetching live canonical Pillar 2 products
// and managing server-authoritative Pillar 2 checkout orders.
import { createClient, SupabaseClient } from '@supabase/supabase-js';
import {
  CanonicalProductPricing,
  getCanonicalProductPricing,
} from '@/lib/pricing/pillar2Pricing';

export interface CanonicalPillar2ProductRow {
  id: string;
  title: string;
  subtitle?: string | null;
  category?: string | null;
  creator_name?: string | null;
  price_ghs: number;
  price_usd?: number | null;
  commission_rate: number;
  drive_delivery_url: string;
  cover_image_url?: string | null;
  description?: string | null;
  features?: string[] | null;
  is_active: boolean;
  total_sales?: number | null;
  price_updated_at?: string | null;
  created_at?: string | null;
  pricing: CanonicalProductPricing;
}

export function getPillar2ServerSupabase(): SupabaseClient | null {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key =
    process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return null;

  return createClient(url, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    },
  });
}

export function enrichPillar2ProductRow(row: any): CanonicalPillar2ProductRow {
  const pricing = getCanonicalProductPricing(row);
  return {
    ...row,
    id: String(row.id),
    title: String(row.title || 'Digital Mastery Program'),
    price_ghs: pricing.basePriceGhs,
    price_usd:
      row?.price_usd !== undefined && row?.price_usd !== null && Number.isFinite(Number(row.price_usd))
        ? Number(Number(row.price_usd).toFixed(2))
        : null,
    commission_rate: pricing.commissionRate,
    drive_delivery_url: String(row.drive_delivery_url || ''),
    is_active: row.is_active !== false,
    pricing,
  };
}

/**
 * Fetches live Pillar 2 products straight from the database with no caching.
 * Returns null on unexpected connection failure so callers can render a clean white-labeled fallback.
 */
export async function fetchLivePillar2Products(options?: {
  activeOnly?: boolean;
}): Promise<CanonicalPillar2ProductRow[] | null> {
  const client = getPillar2ServerSupabase();
  if (!client) return null;

  try {
    let query = client
      .from('pillar2_products')
      .select('*')
      .order('created_at', { ascending: true });

    if (options?.activeOnly) {
      query = query.eq('is_active', true);
    }

    const queryPromise = Promise.resolve(query).then((res) => res);
    const timeoutPromise = new Promise<{ data: null; error: { message: string } }>((resolve) =>
      setTimeout(() => resolve({ data: null, error: { message: 'timeout' } }), 4000)
    );

    const { data, error } = await Promise.race([queryPromise, timeoutPromise]);
    if (error) {
      console.error('[pillar2Catalog] failed to load live products:', error.message);
      return null;
    }

    return (data || []).map(enrichPillar2ProductRow);
  } catch (err) {
    console.error('[pillar2Catalog] unexpected error loading live products:', err);
    return null;
  }
}

/**
 * Resolves a single active (or optionally inactive) Pillar 2 product by exact ID
 * or case-insensitive ID match. Returns null if not found.
 */
export async function findLivePillar2ProductByIdOrSlug(
  productIdOrSlug: string,
  options?: { activeOnly?: boolean; client?: SupabaseClient }
): Promise<CanonicalPillar2ProductRow | null> {
  const cleanId = String(productIdOrSlug || '').trim();
  if (!cleanId) return null;

  const client = options?.client || getPillar2ServerSupabase();
  if (!client) return null;

  try {
    let query = client
      .from('pillar2_products')
      .select('*')
      .ilike('id', cleanId)
      .limit(1);

    if (options?.activeOnly !== false) {
      query = query.eq('is_active', true);
    }

    const { data, error } = await query.maybeSingle();
    if (error || !data) return null;

    return enrichPillar2ProductRow(data);
  } catch (err) {
    console.error('[pillar2Catalog] lookup error:', err);
    return null;
  }
}

/**
 * Checks whether a Postgres error indicates a missing optional table/column
 * (e.g., before an idempotent migration has been applied).
 */
export function isMissingSchemaObjectError(err: any): boolean {
  const code = String(err?.code || '');
  const msg = String(err?.message || '');
  return (
    code === '42P01' ||
    code === '42703' ||
    code === 'PGRST204' ||
    code === 'PGRST205' ||
    /does not exist|could not find the table|could not find the .* column/i.test(msg)
  );
}

/**
 * Validates an affiliate referral code against a real profile in public.profiles.
 * Returns null if missing, 'DIRECT', or unmatched.
 */
export async function resolveVerifiedAffiliateProfile(
  client: SupabaseClient,
  rawRef: string | null | undefined
): Promise<{ id: string; code: string; email: string | null; fullName: string | null } | null> {
  const cleanRef = String(rawRef || '').trim();
  if (!cleanRef || cleanRef.toUpperCase() === 'DIRECT') return null;

  try {
    const { data } = await client
      .from('profiles')
      .select('id, affiliate_code, email, full_name, first_name')
      .ilike('affiliate_code', cleanRef)
      .limit(1)
      .maybeSingle();

    if (!data?.id) return null;
    return {
      id: data.id,
      code: String(data.affiliate_code || cleanRef).trim(),
      email: data.email || null,
      fullName: data.full_name || data.first_name || null,
    };
  } catch {
    return null;
  }
}
