import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import ApplyProPageClient from '@/components/services/ApplyProPageClient';

export const metadata: Metadata = {
  title: 'Work With HorPal — Apply as a Verified Specialist',
  description:
    'Join the vetted HorPal Specialist Network in 3 simple steps. Zero listing fee, global clients, and escrow-protected payouts.',
  alternates: {
    canonical: '/services/apply',
  },
  openGraph: {
    title: 'Work With HorPal — Apply as a Verified Specialist | HorPal',
    description:
      'Apply to join HorPal Services and serve global and local clients with escrow-protected payouts.',
    url: 'https://horpal.com/services/apply',
    siteName: 'HorPal',
    type: 'website',
  },
};

export default function ApplyProPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050507] text-[#F5C451] flex items-center justify-center text-sm font-mono uppercase tracking-widest">
          Loading Application...
        </div>
      }
    >
      <ApplyProPageClient />
    </Suspense>
  );
}
