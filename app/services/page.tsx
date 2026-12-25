import React, { Suspense } from 'react';
import ServicesMarketplaceClient from '@/components/services/ServicesMarketplaceClient';

export const metadata = {
  title: 'HorPal Services — Hire Verified Global & Local Specialists | horpal.com',
  description:
    'Pillar 4 by HorPal: 16 flagship remote digital and in-person services with escrow protection, 4-digit Safe-Handshake PINs, power bundles, and free Google entry.',
};

export default function ServicesPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] text-[#E8BD54] flex items-center justify-center text-xs font-mono tracking-widest uppercase">
          Loading HorPal Services...
        </div>
      }
    >
      <ServicesMarketplaceClient />
    </Suspense>
  );
}
