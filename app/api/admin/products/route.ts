import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { createClient } from '@supabase/supabase-js';
import {
  getCanonicalProductPricing,
  normalizeCommissionPercent,
} from '@/lib/pricing/pillar2Pricing';
import {
  enrichPillar2ProductRow,
  isMissingSchemaObjectError,
} from '@/lib/server/pillar2Catalog';
import { convertFromGhs, fetchServerFxRates } from '@/lib/currency/globalFx';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

const MASTER_ADMINS = [
  'horpalservice@gmail.com',
  'geestablish@gmail.com',
  'earnmegaservice@gmail.com',
];

function getAdminSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseServiceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!supabaseUrl || !supabaseServiceKey) {
    throw new Error('Missing server database configuration');
  }
  return createClient(supabaseUrl, supabaseServiceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    },
  });
}

function getPublicReadSupabase() {
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !key) {
    throw new Error('Missing server database configuration');
  }
  return createClient(supabaseUrl, key, {
    auth: { autoRefreshToken: false, persistSession: false },
    global: {
      fetch: (input, init) => fetch(input, { ...init, cache: 'no-store' }),
    },
  });
}

function revalidatePillar2Routes(productId?: string) {
  try {
    revalidatePath('/affiliate');
    revalidatePath('/affiliate/payout-portal');
    revalidatePath('/geemings-command-x9v2');
    revalidatePath('/p/[slug]', 'page');
    revalidatePath('/shop/[handle]', 'page');
    if (productId) {
      revalidatePath(`/p/${productId}`);
    }
  } catch (err) {
    console.warn('[admin/products] revalidatePath warning:', err);
  }
}

async function verifyAdminRequest(request: Request, adminSupabase: any): Promise<boolean> {
  const authHeader = request.headers.get('Authorization');
  if (authHeader) {
    const token = authHeader.replace(/^Bearer\s+/i, '').trim();
    if (token) {
      const { data: { user } } = await adminSupabase.auth.getUser(token);
      if (user?.email && MASTER_ADMINS.includes(user.email.toLowerCase().trim())) {
        return true;
      }
    }
  }
  return false;
}

export async function GET(request: Request) {
  try {
    const dbClient = getPublicReadSupabase();
    const { searchParams } = new URL(request.url);
    const activeOnly = searchParams.get('activeOnly') === 'true';
    const productId = searchParams.get('id') || searchParams.get('prod') || '';

    let query = dbClient
      .from('pillar2_products')
      .select('*')
      .order('created_at', { ascending: true });

    if (activeOnly) {
      query = query.eq('is_active', true);
    }
    if (productId.trim()) {
      query = query.ilike('id', productId.trim());
    }

    const { data, error } = await query;
    if (error) {
      return NextResponse.json(
        { success: false, error: 'Unable to load products right now.' },
        { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
      );
    }

    const products = (data || []).map(enrichPillar2ProductRow);

    return NextResponse.json(
      { success: true, products },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: 'Failed to load products.' },
      { status: 500, headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  }
}

export async function POST(request: Request) {
  try {
    const adminSupabase = getAdminSupabase();
    const isAuthorized = await verifyAdminRequest(request, adminSupabase);
    if (!isAuthorized) {
      return NextResponse.json({ success: false, error: 'Unauthorized Admin Access' }, { status: 401 });
    }

    const body = await request.json();
    const title = String(body.title || body.name || '').trim();
    const pricing = getCanonicalProductPricing({
      price_ghs: body.price_ghs ?? body.priceGHS,
      commission_rate: body.commission_rate,
      commission_percent: body.commission_percent ?? body.commissionPercent,
    });
    const driveDeliveryUrl = String(body.drive_delivery_url || body.drive_url || body.deliveryUrl || '').trim();
    const creatorName = String(body.creator_name || body.creator || 'Gerald').trim() || 'Gerald';
    const category = String(body.category || 'Digital Mastery').trim() || 'Digital Mastery';
    const subtitle = String(body.subtitle || body.headline || '').trim();
    const description = String(body.description || body.subheadline || '').trim();
    const coverImageUrl = String(body.cover_image_url || body.imageUrl || '').trim();

    if (!title || !pricing.isValid || !driveDeliveryUrl) {
      return NextResponse.json(
        { success: false, error: 'Product Title, valid Price (GH₵ >= 1.00), and Google Drive Delivery URL are required.' },
        { status: 400 }
      );
    }

    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 28);
    const id = String(body.id || '').trim() || `prod_${slug || 'custom'}_${Date.now().toString(36)}`;

    let features: string[] = [];
    if (Array.isArray(body.features)) {
      features = body.features.map((f: any) => String(f).trim()).filter(Boolean);
    } else if (typeof body.features === 'string' && body.features.trim()) {
      features = body.features
        .split('\n')
        .map((s: string) => s.trim())
        .filter(Boolean);
    }
    if (features.length === 0) {
      features = [
        `Complete step-by-step ${title} implementation blueprint`,
        `Created & verified by ${creatorName}`,
        'Instant Google Drive Vault delivery upon Paystack verification',
        `Includes ${pricing.commissionPercent}% instant affiliate commission split in Pillar 2 Marketplace`,
      ];
    }

    const fx = await fetchServerFxRates();
    const syncedPriceUsd = Number(convertFromGhs(pricing.basePriceGhs, 'USD', fx.rates).toFixed(2));
    const nowIso = new Date().toISOString();
    const baseRow: Record<string, any> = {
      id,
      title,
      subtitle: subtitle || `Master ${title} — Official HorPal Digital Vault`,
      category,
      creator_name: creatorName,
      price_ghs: pricing.basePriceGhs,
      price_usd: syncedPriceUsd,
      commission_rate: pricing.commissionRate,
      drive_delivery_url: driveDeliveryUrl,
      cover_image_url: coverImageUrl || null,
      description:
        description ||
        `Unlock instant access to ${title} by ${creatorName}, including complete training resources and ${pricing.commissionPercent}% affiliate resale rights.`,
      features,
      is_active: body.is_active !== false,
      total_sales: Number(body.total_sales || 0),
    };

    let { data, error } = await adminSupabase
      .from('pillar2_products')
      .upsert({ ...baseRow, price_updated_at: nowIso }, { onConflict: 'id' })
      .select('*')
      .single();

    if (error && isMissingSchemaObjectError(error)) {
      const retry = await adminSupabase
        .from('pillar2_products')
        .upsert(baseRow, { onConflict: 'id' })
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Failed to publish product' },
        { status: 500 }
      );
    }

    revalidatePillar2Routes(data.id);

    try {
      await adminSupabase.channel('horpal_godmode_command').send({
        type: 'broadcast',
        event: 'PRODUCTS_UPDATED',
        payload: { productId: data.id, action: 'upsert', timestamp: Date.now() },
      });
    } catch (_) {}

    return NextResponse.json(
      { success: true, product: enrichPillar2ProductRow(data) },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to publish product' },
      { status: 500 }
    );
  }
}

export async function PATCH(request: Request) {
  try {
    const adminSupabase = getAdminSupabase();
    const isAuthorized = await verifyAdminRequest(request, adminSupabase);
    if (!isAuthorized) {
      return NextResponse.json({ success: false, error: 'Unauthorized Admin Access' }, { status: 401 });
    }

    const body = await request.json();
    const id = String(body.id || '').trim();
    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing product id' }, { status: 400 });
    }

    const updates: Record<string, any> = {};
    let touchedPricing = false;

    if (typeof body.title === 'string' && body.title.trim()) updates.title = body.title.trim();
    if (typeof body.subtitle === 'string') updates.subtitle = body.subtitle.trim();
    if (typeof body.category === 'string' && body.category.trim()) updates.category = body.category.trim();
    if (typeof body.creator_name === 'string' && body.creator_name.trim()) {
      updates.creator_name = body.creator_name.trim();
    }

    if (body.price_ghs !== undefined || body.priceGHS !== undefined) {
      const candidate = getCanonicalProductPricing({
        price_ghs: body.price_ghs ?? body.priceGHS,
      });
      if (!candidate.isValid) {
        return NextResponse.json(
          { success: false, error: 'Invalid price. Enter a valid amount of GH₵ 1.00 or more.' },
          { status: 400 }
        );
      }
      const fx = await fetchServerFxRates();
      updates.price_ghs = candidate.basePriceGhs;
      updates.price_usd = Number(convertFromGhs(candidate.basePriceGhs, 'USD', fx.rates).toFixed(2));
      touchedPricing = true;
    }

    if (
      body.commission_rate !== undefined ||
      body.commission_percent !== undefined ||
      body.commissionPercent !== undefined
    ) {
      const pct = normalizeCommissionPercent({
        commission_rate: body.commission_rate,
        commission_percent: body.commission_percent ?? body.commissionPercent,
      });
      updates.commission_rate = Number((pct / 100).toFixed(4));
      touchedPricing = true;
    }

    if (typeof body.drive_delivery_url === 'string' && body.drive_delivery_url.trim()) {
      updates.drive_delivery_url = body.drive_delivery_url.trim();
    }
    if (typeof body.cover_image_url === 'string') {
      updates.cover_image_url = body.cover_image_url.trim() || null;
    }
    if (typeof body.description === 'string') {
      updates.description = body.description.trim();
    }
    if (Array.isArray(body.features)) {
      updates.features = body.features;
    }
    if (typeof body.is_active === 'boolean') {
      updates.is_active = body.is_active;
    }

    const updatePayload = touchedPricing
      ? { ...updates, price_updated_at: new Date().toISOString() }
      : updates;

    let { data, error } = await adminSupabase
      .from('pillar2_products')
      .update(updatePayload)
      .eq('id', id)
      .select('*')
      .single();

    if (error && touchedPricing && isMissingSchemaObjectError(error)) {
      const retry = await adminSupabase
        .from('pillar2_products')
        .update(updates)
        .eq('id', id)
        .select('*')
        .single();
      data = retry.data;
      error = retry.error;
    }

    if (error || !data) {
      return NextResponse.json(
        { success: false, error: error?.message || 'Failed to update product' },
        { status: 500 }
      );
    }

    revalidatePillar2Routes(id);

    try {
      await adminSupabase.channel('horpal_godmode_command').send({
        type: 'broadcast',
        event: 'PRODUCTS_UPDATED',
        payload: { productId: id, action: 'update', timestamp: Date.now() },
      });
    } catch (_) {}

    return NextResponse.json(
      { success: true, product: enrichPillar2ProductRow(data) },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to update product' },
      { status: 500 }
    );
  }
}

export async function DELETE(request: Request) {
  try {
    const adminSupabase = getAdminSupabase();
    const isAuthorized = await verifyAdminRequest(request, adminSupabase);
    if (!isAuthorized) {
      return NextResponse.json({ success: false, error: 'Unauthorized Admin Access' }, { status: 401 });
    }

    const { searchParams } = new URL(request.url);
    let id = searchParams.get('id') || '';
    if (!id) {
      const body = await request.json().catch(() => ({}));
      id = String(body.id || body.productId || '').trim();
    }

    if (!id) {
      return NextResponse.json({ success: false, error: 'Missing product id' }, { status: 400 });
    }

    const { error } = await adminSupabase.from('pillar2_products').delete().eq('id', id);
    if (error) {
      return NextResponse.json({ success: false, error: error.message }, { status: 500 });
    }

    revalidatePillar2Routes(id);

    try {
      await adminSupabase.channel('horpal_godmode_command').send({
        type: 'broadcast',
        event: 'PRODUCTS_UPDATED',
        payload: { productId: id, action: 'delete', timestamp: Date.now() },
      });
    } catch (_) {}

    return NextResponse.json(
      { success: true, deletedId: id },
      { headers: { 'Cache-Control': 'no-store, max-age=0' } }
    );
  } catch (err: any) {
    return NextResponse.json(
      { success: false, error: err?.message || 'Failed to delete product' },
      { status: 500 }
    );
  }
}
