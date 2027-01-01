// Tiny dependency-free helpers that are safe to import from BOTH client components and server code.

/** ISO-3166-1 alpha-2 -> emoji flag (regional indicator symbols). Unknown -> 🌍 */
export function flagForCountry(code: string | null | undefined): string {
  const cc = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return '🌍';
  return String.fromCodePoint(0x1f1e6 + cc.charCodeAt(0) - 65, 0x1f1e6 + cc.charCodeAt(1) - 65);
}

/** `🇬🇭 Ghana` — or `🇬🇭 Ghana (GH)` with includeCode. Returns '' when no country is known. */
export function countryLabel(code: string | null | undefined, name?: string | null, includeCode = false): string {
  const cc = String(code || '').toUpperCase();
  const label = (name || '').trim();
  if (!label) return '';
  return `${flagForCountry(cc)} ${label}${includeCode && cc ? ` (${cc})` : ''}`;
}

export function resolveCountryNameClient(code: string | null | undefined, fallback = 'Ghana'): string {
  const cc = String(code || '').trim().toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return fallback;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      const dn = new Intl.DisplayNames(['en'], { type: 'region' });
      const resolved = dn.of(cc);
      if (resolved && resolved !== cc) return resolved;
    }
  } catch {}
  return fallback;
}

const CLIENT_COUNTRY_TO_CURRENCY: Record<string, string> = {
  US: 'USD', GH: 'GHS', NG: 'NGN', KE: 'KES', ZA: 'ZAR', GB: 'GBP', CA: 'CAD',
  AU: 'AUD', AE: 'AED', IN: 'INR', JP: 'JPY', BR: 'BRL', MX: 'MXN', CH: 'CHF',
  SG: 'SGD', PH: 'PHP', SA: 'SAR', JM: 'JMD', CM: 'XAF', UG: 'UGX', TZ: 'TZS',
  RW: 'RWF', DE: 'EUR', FR: 'EUR', ES: 'EUR', IT: 'EUR', NL: 'EUR', IE: 'EUR',
  PT: 'EUR', BE: 'EUR', AT: 'EUR', CI: 'XOF', SN: 'XOF', TG: 'XOF', BJ: 'XOF',
  BF: 'XOF', ML: 'XOF',
};

export function getSuggestedCurrencyClient(code: string | null | undefined): string {
  const cc = String(code || '').trim().toUpperCase();
  return CLIENT_COUNTRY_TO_CURRENCY[cc] || 'USD';
}

export const P4_COUNTRY_OVERRIDE_KEY = 'horpal_p4_country_override';
