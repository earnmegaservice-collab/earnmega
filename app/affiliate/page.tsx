import type { Metadata } from "next";
import AffiliatePageClient from "./AffiliatePageClient";
import { fetchLivePillar2Products } from "@/lib/server/pillar2Catalog";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "HorPal Affiliate Marketing — Digital Product Marketplace & Partner Program",
  description:
    "Explore HorPal Affiliate Marketing: a commission-based digital product marketplace and partner program with transparent link attribution, partner analytics, published governance rules, and scheduled payouts.",
  alternates: {
    canonical: "/affiliate",
  },
  openGraph: {
    title: "HorPal Affiliate Marketing — Digital Product Marketplace & Partner Program | HorPal",
    description:
      "Explore HorPal Affiliate Marketing: a commission-based digital product marketplace and partner program with transparent link attribution, partner analytics, published governance rules, and scheduled payouts.",
    url: "https://www.horpal.com/affiliate",
    siteName: "HorPal",
    type: "website",
    locale: "en_US",
    images: [
      {
        url: "/opengraph-image",
        width: 1200,
        height: 630,
        alt: "HorPal Affiliate Marketing — Digital Product Marketplace & Partner Program | HorPal",
      },
    ],
  },
  twitter: {
    card: "summary_large_image",
    title: "HorPal Affiliate Marketing — Digital Product Marketplace & Partner Program | HorPal",
    description:
      "Explore HorPal Affiliate Marketing: a commission-based digital product marketplace and partner program with transparent link attribution, partner analytics, published governance rules, and scheduled payouts.",
    images: ["/opengraph-image"],
  },
};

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
