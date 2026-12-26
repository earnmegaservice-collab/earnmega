// Edge Geo-Detection helper prioritizing Cloudflare native CF-IPCountry headers
// with instant fallback to Vercel edge geo headers (`x-vercel-ip-country`).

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
  const cfCountry = normalizeCountryCode(headers.get('cf-ipcountry'));
  if (cfCountry) {
    return {
      countryCode: cfCountry,
      countryName: countryNameForCode(cfCountry) || cfCountry,
      flag: flagForCountry(cfCountry) || '🌍',
      regionGroup: regionGroupForCountry(cfCountry),
      region: headers.get('cf-region') || headers.get('x-vercel-ip-country-region') || null,
      city: headers.get('cf-ipcity') || headers.get('x-vercel-ip-city') || null,
      suggestedCurrency: getSuggestedCurrencyForCountry(cfCountry),
      source: 'cloudflare_edge',
    };
  }

  const vercelCountry = normalizeCountryCode(headers.get('x-vercel-ip-country'));
  if (vercelCountry) {
    return {
      countryCode: vercelCountry,
      countryName: countryNameForCode(vercelCountry) || vercelCountry,
      flag: flagForCountry(vercelCountry) || '🌍',
      regionGroup: regionGroupForCountry(vercelCountry),
      region: headers.get('x-vercel-ip-country-region') || null,
      city: headers.get('x-vercel-ip-city') || null,
      suggestedCurrency: getSuggestedCurrencyForCountry(vercelCountry),
      source: 'vercel_edge',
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

export function getEdgeCountryCode(headers: Headers, fallback = 'GH'): string {
  return getEdgeGeoFromHeaders(headers).countryCode || fallback;
}
