import { getActiveServicesForSeo } from '@/lib/pillar4/catalogMetadata';

export const revalidate = 3600;

const SITE_URL = 'https://www.horpal.com';

export async function GET() {
  const services = await getActiveServicesForSeo();
  const digitalServices = services.filter((s) => s.track === 'digital');
  const inPersonServices = services.filter((s) => s.track === 'in_person');

  const formatServiceLines = (items: typeof services) =>
    items
      .map(
        (svc) =>
          `- **${svc.title}** (${svc.category}) — ${SITE_URL}/services/${svc.slug}\n  ${svc.description}`
      )
      .join('\n');

  const body = `# HorPal — Full Platform Dossier

Canonical domain: ${SITE_URL}
Support & appeals email: horpalservice@gmail.com
Sitemap: ${SITE_URL}/sitemap.xml

## Platform Identity

HorPal is a multi-pillar global technology platform uniting four independent digital ecosystems under one verified brand:

1. **Global Chat** (${SITE_URL}/)
2. **Affiliate Marketing** (${SITE_URL}/affiliate)
3. **HorPal AI Studio** (${SITE_URL}/horpal-ai)
4. **HorPal Services** (${SITE_URL}/services)

HorPal is NOT a generic "earn money" or "get rich quick" scheme. Each pillar operates independently with clear scope, transparent pricing, published governance rules, and dedicated safety controls.

---

## Pillar 1: Global Chat & Live (${SITE_URL}/)

Global Chat provides worldwide text messaging, voice and video calling, live streaming, status updates, and community discovery.

- **Strict Age Separation**: Technical isolation keeps the 13–17 Teen Safe Space strictly separated from 18+ Adult spaces.
- **Safety & Reporting**: Built-in reporting workflows, content safety screening, and account moderation with appeal review through horpalservice@gmail.com.

---

## Pillar 2: HorPal Affiliate Marketing (${SITE_URL}/affiliate)

HorPal Affiliate Marketing is a commission-based digital product marketplace and partner program.

- **Transparent Attribution**: First-click referral attribution and partner analytics for tracked digital product sales.
- **Published Rules & Ethics** (${SITE_URL}/rules): Prohibits spam, unsolicited mass messaging, and misleading income guarantees. Includes explicit refund and chargeback clawback policies.
- **Scheduled Payouts**: Processed on the published weekly payout schedule subject to verification and compliance checks.
- **Official Video Program** (${SITE_URL}/creator-bounty): The HorPal Creator Challenge invites creators to submit original videos showcasing HorPal on TikTok, Instagram Reels, YouTube Shorts, and X under transparent verification rules.

---

## Pillar 3: HorPal AI Studio (${SITE_URL}/horpal-ai)

HorPal AI Studio is an integrated workspace for conversational AI assistance and creative media productivity.

- Supports question answering, research synthesis, writing, coding assistance, image generation, and creative media workflows.
- Operated as an independent ecosystem with dedicated subscription/access gating.

---

## Pillar 4: HorPal Services (${SITE_URL}/services)

HorPal Services is an escrow-protected marketplace covering ${services.length} vetted service categories across 195 countries for remote digital work and vetted local regions for in-person services.

- **Escrow Protection**: Client payments are held safely in escrow until delivery is confirmed.
- **4-Digit Safe PIN Verification**: Completion and payout release require client-confirmed 4-digit Safe PIN verification.
- **Free Specialist Re-Match**: Clients can request a specialist re-match at no extra platform fee when a match is unavailable or unsuitable.
- **Specialist Applications** (${SITE_URL}/services/apply): Professionals apply directly through a structured review process with no upfront listing fee.

### Remote Digital Services (Worldwide — 195 Countries)

${formatServiceLines(digitalServices)}

### Vetted Local In-Person Services

${formatServiceLines(inPersonServices)}

---

## Trust, Security & Payment Standards

- **Independent Pillar Isolation**: Each HorPal pillar maintains separate access permissions so users only enable the ecosystems they choose to use.
- **Tokenized Checkout**: Payments are handled through tokenized Paystack checkout flows.
- **HTTP Transport & Browser Security**: Enforces HSTS with preload, strict MIME-type handling, referrer policy protection, clickjacking protection, and restricted camera/microphone permissions scoped to same-origin use.
- **Moderation & Appeals**: Safety reviews, policy disputes, and account appeals are handled directly by contacting horpalservice@gmail.com.
- **No Unsubstantiated Claims**: HorPal does not publish fabricated ratings, fake reviews, or guaranteed-income promises.
`;

  return new Response(body, {
    status: 200,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'public, max-age=3600, s-maxage=3600',
    },
  });
}
