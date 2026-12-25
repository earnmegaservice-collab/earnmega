import React, { Suspense } from 'react';
import ApplyProPageClient from '@/components/services/ApplyProPageClient';

export const metadata = {
  title: 'Work With HorPal — Apply as a Specialist | horpal.com',
  description:
    'Join the vetted HorPal Specialist Network in 3 simple steps. Zero listing fee, global clients, and escrow-protected payouts.',
};

export default function ApplyProPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] text-[#E8BD54] flex items-center justify-center text-sm font-mono uppercase tracking-widest">
          Loading Application...
        </div>
      }
    >
      <ApplyProPageClient />
    </Suspense>
  );
}
