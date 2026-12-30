import type { Metadata } from 'next';
import React, { Suspense } from 'react';
import { notFound } from 'next/navigation';
import { getServiceForSeoBySlug } from '@/lib/pillar4/catalogMetadata';
import ServiceBookingPageClient from '@/components/services/ServiceBookingPageClient';

const SITE_URL = 'https://www.horpal.com';

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const svc = await getServiceForSeoBySlug(slug);
  const title = svc ? `${svc.title} — HorPal Services` : 'HorPal Services';
  const description =
    svc?.description ||
    'Book a vetted remote digital or local in-person specialist on HorPal Services with escrow protection and 4-digit Safe PIN verification.';
  const canonicalPath = `/services/${slug}`;

  return {
    title,
    description,
    alternates: {
      canonical: canonicalPath,
    },
    openGraph: {
      title: `${title} | HorPal`,
      description,
      url: `${SITE_URL}${canonicalPath}`,
      siteName: 'HorPal',
      type: 'website',
      locale: 'en_US',
      images: [
        {
          url: '/opengraph-image',
          width: 1200,
          height: 630,
          alt: `${title} | HorPal`,
        },
      ],
    },
    twitter: {
      card: 'summary_large_image',
      title: `${title} | HorPal`,
      description,
      images: ['/opengraph-image'],
    },
  };
}

export default async function ServiceDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const svc = await getServiceForSeoBySlug(slug);
  if (!svc && !/^[a-z0-9-]+$/.test(slug)) {
    notFound();
  }

  const serviceName = svc?.title || 'HorPal Service';
  const serviceDescription =
    svc?.description ||
    'Reserve a vetted HorPal specialist with escrow protection and 4-digit Safe PIN verification.';
  const isDigital = (svc?.track ?? 'digital') === 'digital';
  const serviceUrl = `${SITE_URL}/services/${slug}`;

  const structuredData = {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'BreadcrumbList',
        itemListElement: [
          {
            '@type': 'ListItem',
            position: 1,
            name: 'HorPal',
            item: `${SITE_URL}/`,
          },
          {
            '@type': 'ListItem',
            position: 2,
            name: 'HorPal Services',
            item: `${SITE_URL}/services`,
          },
          {
            '@type': 'ListItem',
            position: 3,
            name: serviceName,
            item: serviceUrl,
          },
        ],
      },
      {
        '@type': 'Service',
        '@id': `${serviceUrl}#service`,
        name: serviceName,
        url: serviceUrl,
        description: serviceDescription,
        category: svc?.category || 'Professional Services',
        serviceType: isDigital
          ? 'Remote Digital Service (195 countries)'
          : 'Vetted Local In-Person Service',
        areaServed: isDigital
          ? 'Worldwide (195 countries)'
          : 'Vetted Local Service Regions',
        provider: { '@id': `${SITE_URL}/#organization` },
      },
    ],
  };

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(structuredData) }}
      />
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#050508] text-[#E8BD54] flex items-center justify-center text-sm font-mono uppercase tracking-widest">
            Loading Service Details...
          </div>
        }
      >
        <ServiceBookingPageClient slug={slug} />
      </Suspense>
    </>
  );
}
