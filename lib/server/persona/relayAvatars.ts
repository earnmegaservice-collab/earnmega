// Pure Node + sharp PNG generator for the 100 luxury colour monogram avatars.
// Uses explicit geometric SVG stroke paths for A-Z / 0-9 so ZERO system fonts are required
// (works identically in CLI tsx and Vercel serverless Linux!).

import sharp from 'sharp';
import type { RelayAvatarSpec } from '../../ai/persona/types';

// Normalized 10x14 vector glyph paths (stroke-based, rounded caps/joins)
const GLYPHS: Record<string, string> = {
  A: 'M 0 14 L 5 0 L 10 14 M 2 9.5 L 8 9.5',
  B: 'M 1 0 L 1 14 M 1 0 L 6.5 0 Q 9.5 0 9.5 3.5 Q 9.5 7 6.5 7 L 1 7 M 1 7 L 7 7 Q 10 7 10 10.5 Q 10 14 7 14 L 1 14',
  C: 'M 9.5 2.5 Q 6 -1 2.5 1.5 Q 0 4 0 7 Q 0 10 2.5 12.5 Q 6 15 9.5 11.5',
  D: 'M 1 0 L 1 14 M 1 0 L 5.5 0 Q 10 1 10 7 Q 10 13 5.5 14 L 1 14',
  E: 'M 9 0 L 1 0 L 1 14 L 9 14 M 1 7 L 7.5 7',
  F: 'M 9 0 L 1 0 L 1 14 M 1 7 L 7.5 7',
  G: 'M 9.5 2.5 Q 6 -1 2.5 1.5 Q 0 4 0 7 Q 0 10 2.5 12.5 Q 6 15 9.5 11.5 L 9.5 7.5 L 5.5 7.5',
  H: 'M 1 0 L 1 14 M 9 0 L 9 14 M 1 7 L 9 7',
  I: 'M 2.5 0 L 7.5 0 M 5 0 L 5 14 M 2.5 14 L 7.5 14',
  J: 'M 2 0 L 8.5 0 M 7 0 L 7 10.5 Q 7 14 4 14 Q 1 14 0.5 11',
  K: 'M 1.5 0 L 1.5 14 M 9.5 0 L 1.5 7.5 L 9.5 14',
  L: 'M 1.5 0 L 1.5 14 L 9 14',
  M: 'M 0.5 14 L 0.5 0 L 5 8 L 9.5 0 L 9.5 14',
  N: 'M 1 14 L 1 0 L 9 14 L 9 0',
  O: 'M 5 0 Q 10 0 10 7 Q 10 14 5 14 Q 0 14 0 7 Q 0 0 5 0 Z',
  P: 'M 1 14 L 1 0 L 6.5 0 Q 10 0 10 4 Q 10 8 6.5 8 L 1 8',
  Q: 'M 5 0 Q 10 0 10 7 Q 10 14 5 14 Q 0 14 0 7 Q 0 0 5 0 Z M 6.5 10.5 L 10 14.5',
  R: 'M 1 14 L 1 0 L 6.5 0 Q 9.8 0 9.8 3.8 Q 9.8 7.6 6.5 7.6 L 1 7.6 M 5.8 7.6 L 9.8 14',
  S: 'M 9 2.5 Q 6.5 0 4 0.5 Q 0.5 1 0.8 4 Q 1 6.5 5 7 Q 9.5 7.5 9.5 10.5 Q 9.5 14 5 14 Q 2 14 0.5 11.5',
  T: 'M 0 0 L 10 0 M 5 0 L 5 14',
  U: 'M 1 0 L 1 9 Q 1 14 5 14 Q 9 14 9 9 L 9 0',
  V: 'M 0.5 0 L 5 14 L 9.5 0',
  W: 'M 0 0 L 2.5 14 L 5 5.5 L 7.5 14 L 10 0',
  X: 'M 0.5 0 L 9.5 14 M 9.5 0 L 0.5 14',
  Y: 'M 0.5 0 L 5 7.2 L 9.5 0 M 5 7.2 L 5 14',
  Z: 'M 0.5 0 L 9.5 0 L 0.5 14 L 9.5 14',
  '0': 'M 5 0 Q 9.5 0 9.5 7 Q 9.5 14 5 14 Q 0.5 14 0.5 7 Q 0.5 0 5 0 Z',
  '1': 'M 2.5 3 L 5.5 0 L 5.5 14 M 2.5 14 L 8.5 14',
  '2': 'M 1 3.5 Q 1.5 0 5 0 Q 9 0 9 3.5 Q 9 6.5 1 14 L 9.5 14',
  '3': 'M 1 2 Q 2 0 5 0 Q 9 0 9 3.5 Q 9 6.5 5 7 Q 9.5 7.5 9.5 10.5 Q 9.5 14 5 14 Q 1.5 14 0.8 11.5',
  '4': 'M 7.5 14 L 7.5 0 L 0.5 9.5 L 9.5 9.5',
  '5': 'M 9 0 L 1.5 0 L 1 6.5 Q 3 5 5.5 5 Q 9.5 5 9.5 9.5 Q 9.5 14 5 14 Q 1.5 14 0.8 11.5',
  '6': 'M 8.5 1.5 Q 6.5 0 4.5 0.5 Q 0.5 2 0.5 8 Q 0.5 14 5 14 Q 9.5 14 9.5 10 Q 9.5 6.5 5 6.5 Q 1.5 6.5 0.5 9',
  '7': 'M 0.5 0 L 9.5 0 L 3 14',
  '8': 'M 5 7 Q 1 6.5 1 3.5 Q 1 0 5 0 Q 9 0 9 3.5 Q 9 6.5 5 7 Q 0.5 7.5 0.5 10.5 Q 0.5 14 5 14 Q 9.5 14 9.5 10.5 Q 9.5 7.5 5 7 Z',
  '9': 'M 1.5 12.5 Q 3.5 14 5.5 13.5 Q 9.5 12 9.5 6 Q 9.5 0 5 0 Q 0.5 0 0.5 4 Q 0.5 7.5 5 7.5 Q 8.5 7.5 9.5 5',
};

function sanitizeChar(ch: string): string {
  const up = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
  return GLYPHS[up] ? up : 'H';
}

function backgroundSvg(spec: RelayAvatarSpec, size: number): string {
  if (spec.style === 'radial') {
    return `
      <defs>
        <radialGradient id="g" cx="30%" cy="25%" r="85%">
          <stop offset="0%" stop-color="${spec.from}"/>
          <stop offset="100%" stop-color="${spec.to}"/>
        </radialGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#g)"/>
      <circle cx="${size * 0.85}" cy="${size * 0.85}" r="${size * 0.42}" fill="${spec.fg}" fill-opacity="0.08"/>
    `;
  }
  if (spec.style === 'split') {
    return `
      <defs>
        <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
          <stop offset="0%" stop-color="${spec.from}"/>
          <stop offset="100%" stop-color="${spec.to}"/>
        </linearGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#g)"/>
      <polygon points="0,${size} ${size},${size * 0.35} ${size},${size}" fill="#000000" fill-opacity="0.16"/>
      <polygon points="0,0 ${size * 0.55},0 0,${size * 0.45}" fill="#FFFFFF" fill-opacity="0.09"/>
    `;
  }
  if (spec.style === 'rings') {
    return `
      <defs>
        <linearGradient id="g" x1="0%" y1="100%" x2="100%" y2="0%">
          <stop offset="0%" stop-color="${spec.to}"/>
          <stop offset="100%" stop-color="${spec.from}"/>
        </linearGradient>
      </defs>
      <rect width="${size}" height="${size}" fill="url(#g)"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.39}" fill="none" stroke="${spec.fg}" stroke-opacity="0.22" stroke-width="5"/>
      <circle cx="${size / 2}" cy="${size / 2}" r="${size * 0.45}" fill="none" stroke="${spec.fg}" stroke-opacity="0.1" stroke-width="2"/>
    `;
  }
  // diagonal (default)
  return `
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${spec.from}"/>
        <stop offset="100%" stop-color="${spec.to}"/>
      </linearGradient>
    </defs>
    <rect width="${size}" height="${size}" fill="url(#g)"/>
    <circle cx="${size * 0.16}" cy="${size * 0.14}" r="${size * 0.28}" fill="#FFFFFF" fill-opacity="0.11"/>
    <circle cx="${size * 0.88}" cy="${size * 0.88}" r="${size * 0.3}" fill="#000000" fill-opacity="0.14"/>
  `;
}

export function renderRelayAvatarSvg(spec: RelayAvatarSpec, size = 512): string {
  const chars = (spec.initials || 'HP').slice(0, 2).split('').map(sanitizeChar);
  const scale = size / 38; // glyph height = 14 * scale ≈ 188px on 512
  const glyphW = 10 * scale;
  const glyphH = 14 * scale;
  const gap = chars.length === 2 ? 3.2 * scale : 0;
  const totalW = chars.length * glyphW + gap;
  const startX = (size - totalW) / 2;
  const startY = (size - glyphH) / 2;
  const strokeW = Math.max(12, Math.round(size * 0.044));

  const letterPaths = chars
    .map((ch, idx) => {
      const x = startX + idx * (glyphW + gap);
      return `<path d="${GLYPHS[ch]}" transform="translate(${x.toFixed(1)},${startY.toFixed(1)}) scale(${scale.toFixed(3)})" fill="none" stroke="${spec.fg}" stroke-width="${(strokeW / scale).toFixed(2)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}">
  ${backgroundSvg(spec, size)}
  <g>${letterPaths}</g>
</svg>`;
}

export async function renderRelayAvatarPng(spec: RelayAvatarSpec, size = 512): Promise<Buffer> {
  const svg = renderRelayAvatarSvg(spec, size);
  return sharp(Buffer.from(svg)).png({ compressionLevel: 8 }).toBuffer();
}
