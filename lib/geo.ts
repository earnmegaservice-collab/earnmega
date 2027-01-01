// Edge Geo-Detection helper prioritizing Vercel geolocation headers
// (`x-vercel-ip-country`, `x-vercel-ip-city`, `x-vercel-ip-country-region`)
// with instant fallback to Cloudflare `cf-ipcountry` headers.

import { countryNameForCode, flagForCountry, isValidCountryCode, regionGroupForCountry, type RegionGroup } from './geoDetect';

export interface EdgeGeoInfo {
  countryCode: string | null;
  countryName: string | null;
  flag: string;
  regionGroup: RegionGroup | null;
  region: string | null;
  city: string | null;
  suggestedCurrency: string;
  source: 'cloudflare_edge' | 'vercel_edge' | 'none';
}

export interface Pillar4GeoSnapshot {
  countryCode: string;
  countryName: string;
  flag: string;
  city: string | null;
  region: string | null;
  suggestedCurrency: string;
  detected: boolean;
}

const COUNTRY_TO_CURRENCY: Record<string, string> = {
  US: 'USD',
  GH: 'GHS',
  NG: 'NGN',
  KE: 'KES',
  ZA: 'ZAR',
  GB: 'GBP',
  CA: 'CAD',
  AU: 'AUD',
  AE: 'AED',
  IN: 'INR',
  JP: 'JPY',
  BR: 'BRL',
  MX: 'MXN',
  CH: 'CHF',
  SG: 'SGD',
  PH: 'PHP',
  SA: 'SAR',
  JM: 'JMD',
  CM: 'XAF',
  UG: 'UGX',
  TZ: 'TZS',
  RW: 'RWF',
  DE: 'EUR',
  FR: 'EUR',
  ES: 'EUR',
  IT: 'EUR',
  NL: 'EUR',
  IE: 'EUR',
  PT: 'EUR',
  BE: 'EUR',
  AT: 'EUR',
  CI: 'XOF',
  SN: 'XOF',
  TG: 'XOF',
  BJ: 'XOF',
  BF: 'XOF',
  ML: 'XOF',
};

let regionDisplayNames: Intl.DisplayNames | null = null;
function getRegionDisplayNames(): Intl.DisplayNames | null {
  if (regionDisplayNames) return regionDisplayNames;
  try {
    if (typeof Intl !== 'undefined' && typeof Intl.DisplayNames === 'function') {
      regionDisplayNames = new Intl.DisplayNames(['en'], { type: 'region' });
    }
  } catch {
    return null;
  }
  return regionDisplayNames;
}

export function resolveCountryDisplayName(code: string | null | undefined): string {
  const cc = String(code || '').trim().toUpperCase();
  if (!cc) return 'Ghana';
  try {
    const intlName = getRegionDisplayNames()?.of(cc);
    if (intlName && intlName !== cc) return intlName;
  } catch {
    // fallback below
  }
  return countryNameForCode(cc) || cc;
}

export function safeDecodeHeader(value: string | null | undefined, max = 80): string | null {
  if (!value) return null;
  let decoded = String(value).trim();
  if (!decoded) return null;
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // keep raw header value if malformed percent-encoding
  }
  decoded = decoded.replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  return decoded ? decoded.slice(0, max) : null;
}

export function getSuggestedCurrencyForCountry(countryCode: string | null | undefined): string {
  const cc = String(countryCode || '').trim().toUpperCase();
  return COUNTRY_TO_CURRENCY[cc] || 'USD';
}

function normalizeCountryCode(raw: string | null | undefined): string | null {
  const cc = String(raw || '').trim().toUpperCase();
  // Cloudflare uses XX (unknown) and T1 (Tor) as special sentinel codes
  if (!cc || cc === 'XX' || cc === 'T1') return null;
  return isValidCountryCode(cc) ? cc : null;
}

export function getEdgeGeoFromHeaders(headers: Headers): EdgeGeoInfo {
  const vercelCountry = normalizeCountryCode(headers.get('x-vercel-ip-country'));
  if (vercelCountry) {
    return {
      countryCode: vercelCountry,
      countryName: resolveCountryDisplayName(vercelCountry),
      flag: flagForCountry(vercelCountry) || '🌍',
      regionGroup: regionGroupForCountry(vercelCountry),
      region:
        safeDecodeHeader(headers.get('x-vercel-ip-country-region')) ||
        safeDecodeHeader(headers.get('cf-region')),
      city:
        safeDecodeHeader(headers.get('x-vercel-ip-city')) ||
        safeDecodeHeader(headers.get('cf-ipcity')),
      suggestedCurrency: getSuggestedCurrencyForCountry(vercelCountry),
      source: 'vercel_edge',
    };
  }

  const cfCountry = normalizeCountryCode(headers.get('cf-ipcountry'));
  if (cfCountry) {
    return {
      countryCode: cfCountry,
      countryName: resolveCountryDisplayName(cfCountry),
      flag: flagForCountry(cfCountry) || '🌍',
      regionGroup: regionGroupForCountry(cfCountry),
      region: safeDecodeHeader(headers.get('cf-region')),
      city: safeDecodeHeader(headers.get('cf-ipcity')),
      suggestedCurrency: getSuggestedCurrencyForCountry(cfCountry),
      source: 'cloudflare_edge',
    };
  }

  return {
    countryCode: null,
    countryName: null,
    flag: '🌍',
    regionGroup: null,
    region: null,
    city: null,
    suggestedCurrency: 'USD',
    source: 'none',
  };
}

export function getInitialPillar4GeoFromHeaders(headers: Headers): Pillar4GeoSnapshot {
  const edge = getEdgeGeoFromHeaders(headers);
  if (edge.countryCode) {
    return {
      countryCode: edge.countryCode,
      countryName: edge.countryName || resolveCountryDisplayName(edge.countryCode),
      flag: edge.flag || flagForCountry(edge.countryCode),
      city: edge.city,
      region: edge.region,
      suggestedCurrency: edge.suggestedCurrency,
      detected: true,
    };
  }

  const devCountry = normalizeCountryCode(process.env.GEO_DEV_COUNTRY);
  if (devCountry) {
    return {
      countryCode: devCountry,
      countryName: resolveCountryDisplayName(devCountry),
      flag: flagForCountry(devCountry),
      city: safeDecodeHeader(process.env.GEO_DEV_CITY),
      region: safeDecodeHeader(process.env.GEO_DEV_REGION),
      suggestedCurrency: getSuggestedCurrencyForCountry(devCountry),
      detected: true,
    };
  }

  return {
    countryCode: 'GH',
    countryName: resolveCountryDisplayName('GH'),
    flag: flagForCountry('GH'),
    city: null,
    region: null,
    suggestedCurrency: getSuggestedCurrencyForCountry('GH'),
    detected: false,
  };
}

export function getEdgeCountryCode(headers: Headers, fallback = 'GH'): string {
  return getEdgeGeoFromHeaders(headers).countryCode || fallback;
}
