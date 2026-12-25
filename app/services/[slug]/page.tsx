import React, { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { SEED_SERVICES } from '@/lib/pillar4/seedData';
import ServiceBookingPageClient from '@/components/services/ServiceBookingPageClient';

export function generateMetadata({ params }: { params: Promise<{ slug: string }> }) {
  return params.then(({ slug }) => {
    const svc = SEED_SERVICES.find((s) => s.slug === slug);
    return {
      title: svc
        ? `${svc.title} — HorPal Services | horpal.com`
        : 'Book Service — HorPal Services | horpal.com',
      description: svc?.description || 'Reserve a vetted HorPal specialist with escrow protection.',
    };
  });
}

export default async function ServiceDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const known = SEED_SERVICES.find((s) => s.slug === slug);
  if (!known && !/^[a-z0-9-]+$/.test(slug)) {
    notFound();
  }

  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-[#050508] text-[#E8BD54] flex items-center justify-center text-sm font-mono uppercase tracking-widest">
          Loading Service Details...
        </div>
      }
    >
      <ServiceBookingPageClient slug={slug} />
    </Suspense>
  );
}
