import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import ServicesMarketplaceClient from '@/components/services/ServicesMarketplaceClient';

export const metadata: Metadata = {
  title: 'HorPal Services — Verified Global Digital & Local Pros',
  description:
    'Hire verified global digital professionals and on-demand local specialists with escrow protection, 4-digit Safe-Handshake PINs, and free Google entry.',
  alternates: {
    canonical: '/services',
  },
  openGraph: {
    title: 'HorPal Services — Verified Global Digital & Local Pros | HorPal',
    description:
      'Sixteen vetted remote digital and in-person services with escrow protection, power bundles, and 4-digit Safe-Handshake PINs.',
    url: 'https://horpal.com/services',
    siteName: 'HorPal',
    type: 'website',
  },
};

export default function ServicesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050507] text-[#F5C451] flex items-center justify-center text-xs font-mono tracking-widest uppercase">
          Loading HorPal Services...
        </div>
      }
    >
      <ServicesMarketplaceClient />
    </Suspense>
  );
}
