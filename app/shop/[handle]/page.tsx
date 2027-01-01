import React from 'react';
import Link from 'next/link';
import { getServiceRoleClient } from '@/lib/server/safeSpace';
import { fetchLivePillar2Products } from '@/lib/server/pillar2Catalog';
import { fetchServerFxRates } from '@/lib/currency/globalFx';
import { getAffiliateTier } from '@/lib/affiliate/tiers';
import { AffiliateStorefrontClient } from '@/components/affiliate/AffiliateStorefrontClient';

export const dynamic = 'force-dynamic';
export const revalidate = 0;

export default async function AffiliateStorefrontPage({
  params,
  searchParams,
}: {
  params: Promise<{ handle: string }>;
  searchParams: Promise<{ currency?: string }>;
}) {
  const { handle } = await params;
  const sp = await searchParams;
  const cleanHandle = decodeURIComponent(handle || '').trim().replace(/^@+/, '');

  const admin = getServiceRoleClient();
  let affiliate: any = null;

  if (cleanHandle) {
    const { data: byUsername } = await admin
      .from('profiles')
      .select('id, username, full_name, first_name, avatar_url, affiliate_code, country_code, country, is_verified')
      .ilike('username', cleanHandle)
      .limit(1)
      .maybeSingle();

    affiliate = byUsername;

    if (!affiliate) {
      const { data: byCode } = await admin
        .from('profiles')
        .select('id, username, full_name, first_name, avatar_url, affiliate_code, country_code, country, is_verified')
        .ilike('affiliate_code', cleanHandle)
        .limit(1)
        .maybeSingle();
      affiliate = byCode;
    }
  }

  if (!affiliate) {
    return (
      <main className="min-h-screen bg-[#050507] text-white flex items-center justify-center p-6">
        <div className="max-w-md w-full rounded-3xl border border-amber-500/30 bg-[#0B0C12] p-8 text-center space-y-4">
          <h1 className="text-2xl font-black text-white">Storefront Not Found</h1>
          <p className="text-sm text-zinc-400">
            We couldn&apos;t find a partner storefront for <strong>@{cleanHandle}</strong>.
          </p>
          <Link
            href="/affiliate"
            className="inline-flex items-center justify-center rounded-2xl bg-gradient-to-r from-[#F6E3A1] to-[#D4A644] px-6 py-3 text-sm font-black text-black"
          >
            Explore HorPal Catalog →
          </Link>
        </div>
      </main>
    );
  }

  const [products, fx, { count: salesCount }] = await Promise.all([
    fetchLivePillar2Products({ activeOnly: true }),
    fetchServerFxRates(),
    admin
      .from('pillar2_sales')
      .select('id', { count: 'exact', head: true })
      .eq('affiliate_user_id', affiliate.id),
  ]);

  const tier = getAffiliateTier(Number(salesCount || 0));

  return (
    <AffiliateStorefrontClient
      affiliate={affiliate}
      products={products || []}
      tier={tier}
      initialCurrency={sp?.currency || null}
      initialRates={fx.rates}
    />
  );
}
