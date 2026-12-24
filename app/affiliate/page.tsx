import AffiliatePageClient from "./AffiliatePageClient";
import { fetchLivePillar2Products } from "@/lib/server/pillar2Catalog";

export const dynamic = "force-dynamic";
export const revalidate = 0;

interface AffiliatePageProps {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
}

export default async function AffiliatePage({ searchParams }: AffiliatePageProps) {
  const resolvedParams = searchParams ? await searchParams : {};
  const rawProd = resolvedParams.prod ?? resolvedParams.product;
  const requestedProductParam = Array.isArray(rawProd)
    ? rawProd[0] || null
    : typeof rawProd === "string"
    ? rawProd.trim() || null
    : null;

  // Always fetch fresh live Pillar 2 products on every request (zero stale cache).
  // Tampered URL params like ?price=, ?amount=, ?commission=, ?discount= are never read.
  const liveProducts = await fetchLivePillar2Products({ activeOnly: true });

  const initialProductUnavailable = Boolean(
    requestedProductParam &&
      Array.isArray(liveProducts) &&
      !liveProducts.some(
        (p) =>
          p.id.toLowerCase() === requestedProductParam.toLowerCase()
      )
  );

  return (
    <AffiliatePageClient
      initialProducts={liveProducts}
      initialProductUnavailable={initialProductUnavailable}
      requestedProductParam={requestedProductParam}
    />
  );
}
