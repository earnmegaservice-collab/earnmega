import type { Metadata } from 'next';
import CreatorBountyHub from '@/components/bounty/CreatorBountyHub';

export const metadata: Metadata = {
  title: 'HorPal Creator Challenge — Official Video Creator Program',
  description:
    'Join the official HorPal Creator Challenge video program for creators publishing original videos showcasing HorPal on TikTok, Instagram Reels, YouTube Shorts, and X under transparent verification guidelines.',
  alternates: {
    canonical: '/creator-bounty',
  },
  openGraph: {
    title: 'HorPal Creator Challenge — Official Video Creator Program | HorPal',
    description:
      'Join the official HorPal Creator Challenge video program for creators publishing original videos showcasing HorPal on TikTok, Instagram Reels, YouTube Shorts, and X under transparent verification guidelines.',
    url: 'https://www.horpal.com/creator-bounty',
    siteName: 'HorPal',
    type: 'website',
    locale: 'en_US',
    images: [
      {
        url: '/opengraph-image',
        width: 1200,
        height: 630,
        alt: 'HorPal Creator Challenge — Official Video Creator Program | HorPal',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'HorPal Creator Challenge — Official Video Creator Program | HorPal',
    description:
      'Join the official HorPal Creator Challenge video program for creators publishing original videos showcasing HorPal on TikTok, Instagram Reels, YouTube Shorts, and X under transparent verification guidelines.',
    images: ['/opengraph-image'],
  },
};

export default function CreatorBountyPage() {
  return <CreatorBountyHub />;
}
