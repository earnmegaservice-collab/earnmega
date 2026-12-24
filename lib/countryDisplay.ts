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
