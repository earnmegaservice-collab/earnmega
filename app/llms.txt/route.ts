export const revalidate = 3600;

const LLMS_TEXT = `# HorPal

> Official public overview of HorPal (https://www.horpal.com) — a multi-pillar global technology platform operating four independent ecosystems: Global Chat, Affiliate Marketing, HorPal AI Studio, and HorPal Services.

HorPal is designed as a modular platform where each pillar operates with transparent, independent access rather than as a speculative or "get rich quick" scheme. Support and moderation inquiries are handled at horpalservice@gmail.com.

## Primary Public Routes

- [HorPal Home](https://www.horpal.com/): Platform gateway presenting all four independent HorPal ecosystems.
- [HorPal Services](https://www.horpal.com/services): Escrow-protected marketplace for 21 vetted services across 4 categories (Home & Family Care, Digital & Tech Pros, Repairs & Trades, Events & Lifestyle).
- [Apply as a Verified Specialist](https://www.horpal.com/services/apply): Application portal for independent professionals joining HorPal Services.
- [HorPal AI Studio](https://www.horpal.com/horpal-ai): Integrated workspace for conversational AI, writing, research, image generation, and creative media tools.
- [HorPal Affiliate Marketing](https://www.horpal.com/affiliate): Commission-based digital product marketplace and partner program with transparent link attribution and published rules.
- [Official Rules & Governance](https://www.horpal.com/rules): Attribution standards, anti-spam ethical marketing rules, refund clawback policy, and payout governance.
- [HorPal Creator Challenge](https://www.horpal.com/creator-bounty): Official video creator program for original content showcasing HorPal on TikTok, Instagram Reels, YouTube Shorts, and X.

## Core Ecosystems

1. **Global Chat** (https://www.horpal.com/): Worldwide messaging, voice and video calls, live streaming, and social discovery with strict age-group isolation separating the 13–17 Teen Safe Space from 18+ Adult spaces.
2. **Affiliate Marketing** (https://www.horpal.com/affiliate): Digital product marketplace offering commission-based marketing with transparent attribution tracking, partner analytics, published anti-spam rules, and scheduled payouts.
3. **HorPal AI Studio** (https://www.horpal.com/horpal-ai): Conversational AI workspace supporting writing, research, software and strategy drafting, image generation, and creative media workflows.
4. **HorPal Services** (https://www.horpal.com/services): Marketplace connecting clients with vetted specialists across 4 categories—Home & Family Care (nannies, house help, cleaning, chefs, elderly care), Digital & Tech Pros (worldwide remote), Repairs & Trades, and Events & Lifestyle—protected by escrow holds, 4-digit Safe-Handshake PIN verification, and free specialist re-match.

## Trust, Safety & Transparency

- **Age-Separated Safe Spaces**: Strict technical separation between 13–17 Teen Safe Space and 18+ Adult environments inside Global Chat.
- **Escrow & Safe-Handshake PIN Verification**: Service bookings are protected in escrow and released only after job confirmation with a 4-digit Safe-Handshake PIN, supported by free specialist re-match if needed.
- **Independent Pillar Access**: Users choose and unlock only the ecosystems they need.
- **Tokenized Checkout**: Payments are processed via tokenized Paystack checkout rather than storing raw card details.
- **Ethical Marketing & Governance**: Published rules prohibit spam, misleading income claims, and fraudulent referrals, with refund/chargeback clawback enforcement.
- **Support & Appeals**: Direct moderation, safety, and appeal review via horpalservice@gmail.com.

## Extended Reference

- [Full HorPal Dossier](https://www.horpal.com/llms-full.txt): Detailed factual reference covering all four pillars, all 21 HorPal Services categories, and platform trust standards.
`;

export function GET() {
  return new Response(LLMS_TEXT, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
