// Server-side automatic location engine helpers (SERVER ONLY — never import into client bundles
// except the tiny pure helpers `flagForCountry` / `countryLabel`, which are safe).
//
// Trust model:
//   * Country / region / city come ONLY from edge-verified request headers that Vercel overwrites on
//     every request (`x-vercel-ip-country`, `x-vercel-ip-country-region`, `x-vercel-ip-city`).
//   * The client may report its browser time zone, but it is used ONLY to raise a "possible VPN /
//     proxy" flag. It never sets a location.
//   * An opt-in GPS fix can refine city / region, and is rejected if its country contradicts the
//     IP-detected country.
import { countries } from 'countries-list';
import { countryLabel, flagForCountry } from './countryDisplay';
import { countryForTimeZone } from './tzCountries';

export type RegionGroup =
  | 'west_africa'
  | 'east_africa'
  | 'southern_africa'
  | 'north_africa'
  | 'central_africa'
  | 'europe'
  | 'north_america'
  | 'south_america'
  | 'asia'
  | 'oceania'
  | 'middle_east';

export interface DetectedGeo {
  country_code: string;
  country_name: string;
  flag: string;
  region_group: RegionGroup | null;
  region_name: string | null;
  city: string | null;
  source: 'vercel_headers' | 'dev_override' | 'dev_ip_lookup';
}

const WEST_AFRICA = ['BJ', 'BF', 'CV', 'CI', 'GM', 'GH', 'GN', 'GW', 'LR', 'ML', 'MR', 'NE', 'NG', 'SN', 'SL', 'TG', 'SH'];
const EAST_AFRICA = ['BI', 'KM', 'DJ', 'ER', 'ET', 'KE', 'MG', 'MW', 'MU', 'YT', 'MZ', 'RE', 'RW', 'SC', 'SO', 'SS', 'UG', 'TZ', 'ZM', 'ZW', 'IO', 'TF'];
const SOUTHERN_AFRICA = ['BW', 'SZ', 'LS', 'NA', 'ZA'];
const NORTH_AFRICA = ['DZ', 'EG', 'LY', 'MA', 'SD', 'TN', 'EH'];
const CENTRAL_AFRICA = ['AO', 'CM', 'CF', 'TD', 'CG', 'CD', 'GQ', 'GA', 'ST'];
const MIDDLE_EAST = ['AE', 'BH', 'IL', 'IQ', 'IR', 'JO', 'KW', 'LB', 'OM', 'PS', 'QA', 'SA', 'SY', 'TR', 'YE'];

export function regionGroupForCountry(code: string | null | undefined): RegionGroup | null {
  const cc = String(code || '').toUpperCase();
  if (!/^[A-Z]{2}$/.test(cc)) return null;
  if (WEST_AFRICA.includes(cc)) return 'west_africa';
  if (EAST_AFRICA.includes(cc)) return 'east_africa';
  if (SOUTHERN_AFRICA.includes(cc)) return 'southern_africa';
  if (NORTH_AFRICA.includes(cc)) return 'north_africa';
  if (CENTRAL_AFRICA.includes(cc)) return 'central_africa';
  if (MIDDLE_EAST.includes(cc)) return 'middle_east';
  const continent = (countries as Record<string, { continent?: string }>)[cc]?.continent;
  switch (continent) {
    case 'EU':
      return 'europe';
    case 'NA':
      return 'north_america';
    case 'SA':
      return 'south_america';
    case 'AS':
      return 'asia';
    case 'OC':
      return 'oceania';
    case 'AF':
      // Any African country not enumerated above (defensive) -> closest large bucket
      return 'central_africa';
    default:
      return null;
  }
}

export function isValidCountryCode(code: unknown): code is string {
  return typeof code === 'string' && /^[A-Za-z]{2}$/.test(code) && Boolean((countries as Record<string, unknown>)[code.toUpperCase()]);
}

export function countryNameForCode(code: string | null | undefined): string | null {
  const cc = String(code || '').toUpperCase();
  const entry = (countries as Record<string, { name?: string }>)[cc];
  return entry?.name || null;
}

export { flagForCountry, countryLabel };

// ---------------------------------------------------------------------------------------------
// Sub-division names. Vercel returns an ISO-3166-2 sub-division CODE (e.g. "CA", "ON"), so for the
// countries where codes are not human-readable we translate the most common ones; for every other
// country the region is simply omitted (the revealed area then reads "City, Country").
// ---------------------------------------------------------------------------------------------
const US_STATES: Record<string, string> = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas', UT: 'Utah',
  VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};
const CA_PROVINCES: Record<string, string> = {
  AB: 'Alberta', BC: 'British Columbia', MB: 'Manitoba', NB: 'New Brunswick', NL: 'Newfoundland and Labrador',
  NS: 'Nova Scotia', NT: 'Northwest Territories', NU: 'Nunavut', ON: 'Ontario', PE: 'Prince Edward Island',
  QC: 'Quebec', SK: 'Saskatchewan', YT: 'Yukon',
};
const AU_STATES: Record<string, string> = {
  NSW: 'New South Wales', VIC: 'Victoria', QLD: 'Queensland', WA: 'Western Australia', SA: 'South Australia',
  TAS: 'Tasmania', ACT: 'Australian Capital Territory', NT: 'Northern Territory',
};
const GB_NATIONS: Record<string, string> = { ENG: 'England', SCT: 'Scotland', WLS: 'Wales', NIR: 'Northern Ireland' };

export function resolveRegionName(countryCode: string, rawRegion: string | null | undefined): string | null {
  const raw = String(rawRegion || '').trim();
  if (!raw) return null;
  const cc = countryCode.toUpperCase();
  const code = raw.toUpperCase();
  if (cc === 'US') return US_STATES[code] || null;
  if (cc === 'CA') return CA_PROVINCES[code] || null;
  if (cc === 'AU') return AU_STATES[code] || null;
  if (cc === 'GB') return GB_NATIONS[code] || null;
  // Already a human-readable name (e.g. reverse-geocoder result) — keep it
  if (raw.length > 3 && /[a-zA-Z]/.test(raw)) return raw.slice(0, 80);
  return null;
}

function cleanPlace(value: string | null | undefined, max = 80): string | null {
  if (!value) return null;
  let v = String(value).trim();
  try {
    v = decodeURIComponent(v);
  } catch {
    // keep raw
  }
  v = v.replace(/[\u0000-\u001f\u007f<>]/g, '').trim();
  return v ? v.slice(0, max) : null;
}

function buildGeo(
  countryCode: string,
  rawRegion: string | null | undefined,
  rawCity: string | null | undefined,
  source: DetectedGeo['source']
): DetectedGeo | null {
  if (!isValidCountryCode(countryCode)) return null;
  const cc = countryCode.toUpperCase();
  return {
    country_code: cc,
    country_name: countryNameForCode(cc) || cc,
    flag: flagForCountry(cc),
    region_group: regionGroupForCountry(cc),
    region_name: resolveRegionName(cc, cleanPlace(rawRegion)),
    city: cleanPlace(rawCity),
    source,
  };
}

export function detectGeoFromHeaders(headers: Headers): DetectedGeo | null {
  const cfCountryRaw = headers.get('cf-ipcountry')?.trim().toUpperCase();
  if (cfCountryRaw && cfCountryRaw !== 'XX' && cfCountryRaw !== 'T1' && isValidCountryCode(cfCountryRaw)) {
    return buildGeo(
      cfCountryRaw,
      headers.get('cf-region') || headers.get('x-vercel-ip-country-region'),
      headers.get('cf-ipcity') || headers.get('x-vercel-ip-city'),
      'vercel_headers'
    );
  }
  const country = headers.get('x-vercel-ip-country');
  if (!country) return null;
  return buildGeo(
    country.trim(),
    headers.get('x-vercel-ip-country-region'),
    headers.get('x-vercel-ip-city'),
    'vercel_headers'
  );
}

function clientIpFromHeaders(headers: Headers): string | null {
  const cfIp = headers.get('cf-connecting-ip')?.trim();
  if (cfIp) return cfIp;
  const fwd = headers.get('x-forwarded-for') || headers.get('x-real-ip') || '';
  const ip = fwd.split(',')[0]?.trim();
  return ip || null;
}

function isPrivateIp(ip: string | null): boolean {
  if (!ip) return true;
  return (
    ip === '::1' ||
    ip.startsWith('127.') ||
    ip.startsWith('10.') ||
    ip.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[01])\./.test(ip) ||
    ip.startsWith('fc') ||
    ip.startsWith('fd') ||
    ip.startsWith('::ffff:127.')
  );
}

async function fetchJson(url: string, timeoutMs = 3500, headers?: Record<string, string>): Promise<any | null> {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    const res = await fetch(url, { signal: controller.signal, headers, cache: 'no-store' });
    clearTimeout(timer);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Detect the caller's geo. Production relies exclusively on Vercel's verified headers (returns null
 * when absent — we never fabricate a location). In `next dev` we also support an env override and a
 * best-effort public IP lookup so the feature can be tested locally.
 */
export async function detectGeo(request: Request): Promise<DetectedGeo | null> {
  const fromHeaders = detectGeoFromHeaders(request.headers);
  if (fromHeaders) return fromHeaders;
  if (process.env.NODE_ENV === 'production') return null;

  const override = process.env.GEO_DEV_COUNTRY;
  if (override) {
    return buildGeo(override.trim(), process.env.GEO_DEV_REGION, process.env.GEO_DEV_CITY, 'dev_override');
  }
  const ip = clientIpFromHeaders(request.headers);
  const url = isPrivateIp(ip) ? 'https://ipapi.co/json/' : `https://ipapi.co/${encodeURIComponent(ip as string)}/json/`;
  const data = await fetchJson(url);
  if (data?.country_code) {
    return buildGeo(String(data.country_code), data.region, data.city, 'dev_ip_lookup');
  }
  return null;
}

/** True when the browser time zone clearly belongs to a DIFFERENT country than the verified IP. */
export function isTimezoneMismatch(ipCountryCode: string, clientTimeZone: string | null | undefined): boolean {
  const tzCountry = countryForTimeZone(clientTimeZone || null);
  if (!tzCountry) return false;
  return tzCountry !== ipCountryCode.toUpperCase();
}

export interface ReverseGeocodeResult {
  country_code: string;
  region_name: string | null;
  city: string | null;
}

/** Coarse reverse geocode of an opt-in GPS fix. Coordinates are NEVER persisted by the caller. */
export async function reverseGeocode(lat: number, lon: number): Promise<ReverseGeocodeResult | null> {
  const bdc = await fetchJson(
    `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${lat}&longitude=${lon}&localityLanguage=en`
  );
  if (bdc?.countryCode && isValidCountryCode(bdc.countryCode)) {
    return {
      country_code: String(bdc.countryCode).toUpperCase(),
      region_name: cleanPlace(bdc.principalSubdivision),
      city: cleanPlace(bdc.city || bdc.locality),
    };
  }
  const nom = await fetchJson(
    `https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=10&addressdetails=1&lat=${lat}&lon=${lon}`,
    4500,
    { 'User-Agent': 'HorPal/1.0 (horpalservice@gmail.com)', 'Accept-Language': 'en' }
  );
  const addr = nom?.address;
  if (addr?.country_code && isValidCountryCode(addr.country_code)) {
    return {
      country_code: String(addr.country_code).toUpperCase(),
      region_name: cleanPlace(addr.state || addr.region),
      city: cleanPlace(addr.city || addr.town || addr.village || addr.municipality || addr.county),
    };
  }
  return null;
}

/** Human readable area for a revealed Location Find: `City, Region, Country` (never coordinates). */
export function formatApproxArea(parts: { city?: string | null; region?: string | null; country?: string | null }): string {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of [parts.city, parts.region, parts.country]) {
    const v = (raw || '').trim();
    if (!v || seen.has(v.toLowerCase())) continue;
    seen.add(v.toLowerCase());
    out.push(v);
  }
  return out.join(', ');
}
