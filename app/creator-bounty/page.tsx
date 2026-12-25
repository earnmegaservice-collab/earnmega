import type { Metadata } from 'next';
import CreatorBountyHub from '@/components/bounty/CreatorBountyHub';

export const metadata: Metadata = {
  title: 'HorPal Creator Challenge — 1,000,000-View Global Bounty',
  description:
    'Create original content showcasing HorPal on TikTok, Instagram Reels, YouTube Shorts, or X. Hit 1M organic views to claim the verified global cash bounty.',
  alternates: {
    canonical: '/creator-bounty',
  },
  openGraph: {
    title: 'HorPal Creator Challenge — 1,000,000-View Global Bounty | HorPal',
    description:
      'Showcase HorPal across major social platforms and claim a verified global cash payout at 1,000,000 organic views.',
    url: 'https://horpal.com/creator-bounty',
    siteName: 'HorPal',
    type: 'website',
  },
};

export default function CreatorBountyPage() {
  return <CreatorBountyHub />;
}
