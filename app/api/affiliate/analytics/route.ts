import { NextResponse } from 'next/server';
import { getAdminClient, paywallErrorResponse, requireAuthedUser } from '@/lib/server/paywall';

export const dynamic = 'force-dynamic';

export async function GET(request: Request) {
  try {
    const admin = getAdminClient();
    const user = await requireAuthedUser(request, admin);

    const { data: prof } = await admin
      .from('profiles')
      .select('id, username, affiliate_code')
      .eq('id', user.id)
      .maybeSingle();

    const affCode = String(prof?.affiliate_code || '').trim();
    const rawHandle = String(prof?.username || affCode || user.id.slice(0, 8)).trim().replace(/^@+/, '');
    const storefrontHandle = `@${rawHandle}`;
    const storefrontUrl = `https://www.horpal.com/shop/${encodeURIComponent(storefrontHandle)}`;

    const safe = async <T,>(p: PromiseLike<{ data: T | null }>): Promise<T | []> => {
      try {
        const r = await p;
        return r?.data ?? ([] as any);
      } catch {
        return [];
      }
    };

    const [clicksRows, intentRows, p2Sales, affSales, products] = await Promise.all([
      affCode
        ? safe(admin.from('affiliate_link_clicks').select('product_id, source, created_at').or(`affiliate_id.eq.${user.id},affiliate_code.ilike.${affCode}`).limit(5000))
        : safe(admin.from('affiliate_link_clicks').select('product_id, source, created_at').eq('affiliate_id', user.id).limit(5000)),
      affCode
        ? safe(admin.from('checkout_intents').select('id, item_id, status, amount_ghs').ilike('affiliate_code', affCode).limit(5000))
        : Promise.resolve([] as any[]),
      safe(admin.from('pillar2_sales').select('product_id, product_title, paystack_reference').eq('affiliate_user_id', user.id).limit(5000)),
      safe(admin.from('affiliate_sales').select('product_id, product_title, paystack_reference, reference').eq('affiliate_id', user.id).limit(5000)),
      safe(admin.from('pillar2_products').select('id, title').limit(200)),
    ]);

    const productTitles = new Map<string, string>();
    for (const p of products as any[]) productTitles.set(String(p.id), String(p.title));

    const clicks = clicksRows as any[];
    const intents = intentRows as any[];
    const totalClicks = clicks.length;
    const checkoutStarts = intents.length;

    const seenRefs = new Set<string>();
    const salesByProduct = new Map<string, number>();
    const clicksByProduct = new Map<string, number>();

    for (const c of clicks) {
      if (!c.product_id) continue;
      clicksByProduct.set(String(c.product_id), (clicksByProduct.get(String(c.product_id)) || 0) + 1);
    }

    for (const s of [...(p2Sales as any[]), ...(affSales as any[])]) {
      const ref = String(s.paystack_reference || s.reference || Math.random());
      if (seenRefs.has(ref)) continue;
      seenRefs.add(ref);
      const pid = String(s.product_id || 'unknown');
      if (s.product_title && !productTitles.has(pid)) productTitles.set(pid, String(s.product_title));
      salesByProduct.set(pid, (salesByProduct.get(pid) || 0) + 1);
    }

    const verifiedSales = seenRefs.size;
    const conversionRatePct =
      totalClicks > 0 ? Number(((verifiedSales / totalClicks) * 100).toFixed(1)) : 0;

    let topProduct: { id: string; title: string; sales: number; clicks: number } | null = null;
    const allProductIds = new Set<string>([...salesByProduct.keys(), ...clicksByProduct.keys()]);
    for (const pid of allProductIds) {
      const sales = salesByProduct.get(pid) || 0;
      const cl = clicksByProduct.get(pid) || 0;
      if (
        !topProduct ||
        sales > topProduct.sales ||
        (sales === topProduct.sales && cl > topProduct.clicks)
      ) {
        topProduct = {
          id: pid,
          title: productTitles.get(pid) || pid,
          sales,
          clicks: cl,
        };
      }
    }

    return NextResponse.json({
      success: true,
      affiliateCode: affCode,
      storefrontHandle,
      storefrontUrl,
      totalClicks,
      checkoutStarts,
      verifiedSales,
      conversionRatePct,
      topProduct,
    });
  } catch (err) {
    return paywallErrorResponse(err);
  }
}
