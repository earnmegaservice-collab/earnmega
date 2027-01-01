import type { Metadata } from 'next';
import { headers } from 'next/headers';
import React, { Suspense } from 'react';
import ApplyProPageClient from '@/components/services/ApplyProPageClient';
import { getInitialPillar4GeoFromHeaders } from '@/lib/geo';

export const metadata: Metadata = {
  title: 'Work With HorPal — Apply as a Verified Specialist',
  description:
    'Apply to join the vetted HorPal Specialist Network for remote digital and local in-person services with escrow-protected payouts and transparent review.',
  alternates: {
    canonical: '/services/apply',
  },
  openGraph: {
    title: 'Work With HorPal — Apply as a Verified Specialist | HorPal',
    description:
      'Apply to join HorPal Services and serve global and local clients with escrow-protected payouts.',
    url: 'https://www.horpal.com/services/apply',
    siteName: 'HorPal',
    type: 'website',
    locale: 'en_US',
    images: [
      {
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'Work With HorPal — Apply as a Verified Specialist | HorPal',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Work With HorPal — Apply as a Verified Specialist | HorPal',
    description:
      'Apply to join HorPal Services and serve global and local clients with escrow-protected payouts.',
    images: ['/opengraph-image'],
  },
};

export default async function ApplyProPage() {
  const hdrs = await headers();
  const initialGeo = getInitialPillar4GeoFromHeaders(hdrs);

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050507] text-[#F5C451] flex items-center justify-center text-sm font-mono uppercase tracking-widest">
          Loading Application...
        </div>
      }
    >
      <ApplyProPageClient initialGeo={initialGeo} />
    </Suspense>
  );
}
