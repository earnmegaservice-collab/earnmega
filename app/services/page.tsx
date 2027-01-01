import type { Metadata } from 'next';
import { headers } from 'next/headers';
import React, { Suspense } from 'react';
import ServicesMarketplaceClient from '@/components/services/ServicesMarketplaceClient';
import { SEED_SERVICES } from '@/lib/pillar4/seedData';
import { getInitialPillar4GeoFromHeaders } from '@/lib/geo';

const SITE_URL = 'https://www.horpal.com';
const PAGE_TITLE = 'HorPal Services — Vetted Global Digital & Local In-Person Services';
const PAGE_DESCRIPTION =
  'Browse 21 vetted services across 4 categories on HorPal Services—Home & Family Care (Nannies, House Help, Elderly Care), Digital & Tech Pros, Repairs & Trades, and Events & Lifestyle—protected by escrow and 4-digit Safe-Handshake PINs.';

export const metadata: Metadata = {
  title: PAGE_TITLE,
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: '/services',
  },
  openGraph: {
    title: `${PAGE_TITLE} | HorPal`,
    description: PAGE_DESCRIPTION,
    url: `${SITE_URL}/services`,
    siteName: 'HorPal',
    type: 'website',
    locale: 'en_US',
    images: [
      {
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: `${PAGE_TITLE} | HorPal`,
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: `${PAGE_TITLE} | HorPal`,
    description: PAGE_DESCRIPTION,
    images: ['/opengraph-image'],
  },
};

const servicesStructuredData = {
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
      ],
    },
    {
      '@type': 'Service',
      '@id': `${SITE_URL}/services#service`,
      name: 'HorPal Services',
      url: `${SITE_URL}/services`,
      description: PAGE_DESCRIPTION,
      serviceType: 'Escrow-Protected Digital and Local In-Person Services Marketplace',
      areaServed: 'Worldwide (195 countries for remote digital services; vetted regional availability for in-person services)',
      provider: { '@id': `${SITE_URL}/#organization` },
      hasOfferCatalog: {
        '@type': 'OfferCatalog',
        name: 'HorPal Services Catalog',
        itemListElement: SEED_SERVICES.map((svc, index) => ({
          '@type': 'Offer',
          position: index + 1,
          itemOffered: {
            '@type': 'Service',
            name: svc.title,
            description: svc.description,
            category: svc.category,
            serviceType:
              svc.track === 'digital'
                ? 'Remote Digital Service (195 countries)'
                : 'Vetted Local In-Person Service',
            url: `${SITE_URL}/services/${svc.slug}`,
          },
        })),
      },
    },
  ],
};

export default async function ServicesPage() {
  const hdrs = await headers();
  const initialGeo = getInitialPillar4GeoFromHeaders(hdrs);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(servicesStructuredData) }}
      />
      <Suspense
        fallback={
          <div className="min-h-screen bg-[#050507] text-[#F5C451] flex items-center justify-center text-xs font-mono tracking-widest uppercase">
            Loading HorPal Services...
          </div>
        }
      >
        <ServicesMarketplaceClient initialGeo={initialGeo} />
      </Suspense>
    </>
  );
}
