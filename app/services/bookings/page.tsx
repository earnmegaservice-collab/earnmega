import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import BookingsPageClient from '@/components/services/BookingsPageClient';

export const metadata: Metadata = {
  title: 'My Bookings — HorPal Services',
  description:
    'Track live HorPal service orders, view your 4-digit Safe-Handshake PINs, chat with your assigned specialist, and submit reviews.',
  alternates: {
    canonical: '/services/bookings',
  },
  robots: {
    index: false,
    follow: false,
  },
};

export default function BookingsPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] text-[#E8BD54] flex items-center justify-center text-sm font-mono uppercase tracking-widest">
          Loading Bookings...
        </div>
      }
    >
      <BookingsPageClient />
    </Suspense>
  );
}
