import type { Metadata } from 'next';
import HomePageClient from './HomePageClient';

const SITE_URL = 'https://www.horpal.com';
const PAGE_TITLE = 'HorPal — Global Chat, Affiliate Marketing, HorPal AI & Services';
const PAGE_DESCRIPTION =
  'HorPal (horpal.com) is the official global platform for Global Chat & Live, Affiliate Marketing, HorPal AI Studio, and escrow-protected HorPal Services.';

export const metadata: Metadata = {
  title: {
    absolute: PAGE_TITLE,
  },
  description: PAGE_DESCRIPTION,
  alternates: {
    canonical: '/',
  },
  openGraph: {
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
    url: `${SITE_URL}/`,
    siteName: 'HorPal',
    type: 'website',
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: PAGE_TITLE,
    description: PAGE_DESCRIPTION,
  },
};

const homepageStructuredData = {
  '@context': 'https://schema.org',
  '@graph': [
    {
      '@type': 'SoftwareApplication',
      '@id': `${SITE_URL}/#app`,
      name: 'HorPal',
      url: `${SITE_URL}/`,
      applicationCategory: 'CommunicationApplication',
      operatingSystem: 'Web',
      description: PAGE_DESCRIPTION,
      publisher: { '@id': `${SITE_URL}/#organization` },
      featureList: [
        'Global Chat with strict 13–17 Teen Safe Space and 18+ Adult separation',
        'Live video streaming, voice calls, and social discovery',
        'Affiliate Marketing digital product marketplace and partner program',
        'HorPal AI Studio for conversational AI, image, and media workflows',
        'HorPal Services with 21 vetted services across 4 categories, escrow protection, 4-digit Safe-Handshake PIN verification, and free specialist re-match',
      ],
    },
    {
      '@type': 'ItemList',
      '@id': `${SITE_URL}/#pillars`,
      name: 'HorPal Four Independent Pillars',
      itemListOrder: 'https://schema.org/ItemListOrderAscending',
      numberOfItems: 4,
      itemListElement: [
        {
          '@type': 'ListItem',
          position: 1,
          name: 'Global Chat',
          description:
            'Worldwide messaging, live streaming, voice and video calls with strict 13–17 Teen Safe Space and 18+ Adult separation.',
          url: `${SITE_URL}/`,
        },
        {
          '@type': 'ListItem',
          position: 2,
          name: 'Affiliate Marketing',
          description:
            'Commission-based digital product marketplace and partner program with transparent attribution and published rules.',
          url: `${SITE_URL}/affiliate`,
        },
        {
          '@type': 'ListItem',
          position: 3,
          name: 'HorPal AI',
          description:
            'Integrated AI studio workspace for conversational assistance, writing, research, image generation, and creative media tools.',
          url: `${SITE_URL}/horpal-ai`,
        },
        {
          '@type': 'ListItem',
          position: 4,
          name: 'HorPal Services',
          description:
            'Twenty-one vetted services across four categories (Home & Family Care, Digital & Tech Pros, Repairs & Trades, Events & Lifestyle) protected by escrow and 4-digit Safe-Handshake PIN verification.',
          url: `${SITE_URL}/services`,
        },
      ],
    },
  ],
};

export default function HomePage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(homepageStructuredData) }}
      />
      <HomePageClient />
    </>
  );
}
