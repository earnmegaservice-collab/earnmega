import React from 'react';
import Link from 'next/link';
import { findLivePillar2ProductByIdOrSlug } from '@/lib/server/pillar2Catalog';
import { fetchServerFxRates } from '@/lib/currency/globalFx';
import { ProductSalesPageClient } from '@/components/affiliate/ProductSalesPageClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function ProductSalesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ ref?: string; currency?: string }>;
}) {
  const { slug } = await params;
  const sp = await searchParams;
  const [product, fx] = await Promise.all([
    findLivePillar2ProductByIdOrSlug(decodeURIComponent(slug), { activeOnly: true }),
    fetchServerFxRates(),
  ]);

  if (!product) {
    return (
      <main className="min-h-screen bg-[#050507] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-amber-500/30 bg-[#0B0C12] p-8 text-center space-y-4">
          <h1 className="text-2xl font-black text-white">Product Not Found</h1>
          <p className="text-sm text-zinc-400">
            This digital product may have been updated or paused. Explore our live catalog instead.
          </p>
          <Link
            href="/affiliate"
            className="inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-6 py-3 text-sm font-black text-black"
          >
            Browse Digital Catalog →
          </Link>
        </div>
      </main>
    );
  }

  return (
    <ProductSalesPageClient
      product={product}
      initialRef={sp?.ref || null}
      initialCurrency={sp?.currency || null}
      initialRates={fx.rates}
    />
  );
}
