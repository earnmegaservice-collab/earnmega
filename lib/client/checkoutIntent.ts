// Fire-and-forget client helper to log Paystack checkout initiation for Recovery Radar.

export interface ClientCheckoutIntentInput {
  userId?: string | null;
  email?: string | null;
  fullName?: string | null;
  country?: string | null;
  pillar: 'pillar1' | 'pillar2' | 'pillar3' | 'pillar4';
  itemId?: string | null;
  itemName: string;
  amountGhs: number;
  paystackRef?: string | null;
  promoCode?: string | null;
  affiliateCode?: string | null;
  checkoutUrl?: string | null;
}

export function trackCheckoutIntent(input: ClientCheckoutIntentInput) {
  try {
    if (typeof window === 'undefined') return;
    void fetch('/api/checkout/intent', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        ...input,
        checkoutUrl: input.checkoutUrl || window.location.href,
      }),
    }).catch(() => {});
  } catch {}
}
