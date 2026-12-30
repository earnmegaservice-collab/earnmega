// Renders vertical aesthetic text status card PNGs and posts them to `public.statuses`.
// Uses `next/og` ImageResponse first (bundled font, crisp text in Next.js serverless),
// with a clean pure-SVG + sharp fallback if ImageResponse isn't available.

import type { SupabaseClient } from '@supabase/supabase-js';
import sharp from 'sharp';

const GRADIENTS: Array<[string, string, string]> = [
  ['#0f172a', '#1e3a8a', '#f8fafc'],
  ['#3b0764', '#9d174d', '#fdf2f8'],
  ['#064e3b', '#0f766e', '#ecfdf5'],
  ['#451a03', '#b45309', '#fffbeb'],
  ['#18181b', '#3f3f46', '#fafafa'],
  ['#172554', '#0369a1', '#f0f9ff'],
  ['#4c0519', '#be123c', '#fff1f2'],
];

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function wrapLines(text: string, maxChars = 24): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let cur = '';
  for (const w of words) {
    if (!cur) {
      cur = w;
    } else if ((cur + ' ' + w).length <= maxChars) {
      cur += ' ' + w;
    } else {
      lines.push(cur);
      cur = w;
    }
  }
  if (cur) lines.push(cur);
  return lines.slice(0, 6);
}

async function renderStatusCardPng(text: string, handle: string, city?: string | null): Promise<Buffer> {
  const [c1, c2, fg] = GRADIENTS[Math.floor(Math.random() * GRADIENTS.length)];
  const width = 720;
  const height = 1280;

  try {
    // Dynamic import keeps CLI scripts free of Next runtime requirement when unnecessary
    const { ImageResponse } = await import('next/og');
    const React = await import('react');
    const el = React.createElement(
      'div',
      {
        style: {
          width: `${width}px`,
          height: `${height}px`,
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-between',
          alignItems: 'center',
          padding: '88px 64px',
          background: `linear-gradient(160deg, ${c1} 0%, ${c2} 100%)`,
          color: fg,
          fontFamily: 'sans-serif',
        },
      },
      React.createElement(
        'div',
        {
          style: {
            display: 'flex',
            fontSize: '24px',
            opacity: 0.72,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
          },
        },
        city || 'HorPal'
      ),
      React.createElement(
        'div',
        {
          style: {
            display: 'flex',
            fontSize: '50px',
            fontWeight: 700,
            lineHeight: 1.32,
            textAlign: 'center',
            maxWidth: '580px',
          },
        },
        text
      ),
      React.createElement(
        'div',
        {
          style: {
            display: 'flex',
            fontSize: '26px',
            opacity: 0.78,
          },
        },
        `@${handle}`
      )
    );
    const resp = new ImageResponse(el as any, { width, height });
    const ab = await resp.arrayBuffer();
    return Buffer.from(ab);
  } catch (err: any) {
    console.warn('[persona:statusCard] ImageResponse fallback to SVG:', err?.message || err);
    const lines = wrapLines(text.replace(/[^\x20-\x7E]/g, ''), 22);
    const lineHeight = 62;
    const startY = Math.round(height / 2 - ((lines.length - 1) * lineHeight) / 2);
    const textEls = lines
      .map(
        (line, i) =>
          `<text x="${width / 2}" y="${startY + i * lineHeight}" text-anchor="middle" fill="${fg}" font-size="44" font-weight="700" font-family="DejaVu Sans, Arial, sans-serif">${escapeXml(line)}</text>`
      )
      .join('\n');
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
      <defs><linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${c1}"/><stop offset="100%" stop-color="${c2}"/>
      </linearGradient></defs>
      <rect width="${width}" height="${height}" fill="url(#bg)"/>
      <text x="${width / 2}" y="110" text-anchor="middle" fill="${fg}" fill-opacity="0.72" font-size="24" font-family="DejaVu Sans, Arial, sans-serif">${escapeXml(city || '')}</text>
      ${textEls}
      <text x="${width / 2}" y="${height - 100}" text-anchor="middle" fill="${fg}" fill-opacity="0.78" font-size="26" font-family="DejaVu Sans, Arial, sans-serif">@${escapeXml(handle)}</text>
    </svg>`;
    return sharp(Buffer.from(svg)).png().toBuffer();
  }
}

export async function createAndPostPersonaStatus(
  admin: SupabaseClient,
  persona: {
    id: string;
    username?: string | null;
    full_name?: string | null;
    city?: string | null;
  },
  text: string
): Promise<{ ok: boolean; mediaUrl?: string; error?: string }> {
  const handle = (persona.username || persona.full_name || 'member').replace(/^@/, '');
  const buf = await renderStatusCardPng(text, handle, persona.city);
  const path = `personas/${persona.id}/status/${Date.now()}.png`;

  const { error: uploadErr } = await admin.storage.from('profile-photos').upload(path, buf, {
    contentType: 'image/png',
    upsert: true,
    cacheControl: '86400',
  });
  if (uploadErr) {
    return { ok: false, error: uploadErr.message };
  }

  const { data: pub } = admin.storage.from('profile-photos').getPublicUrl(path);
  const mediaUrl = pub?.publicUrl;
  if (!mediaUrl) return { ok: false, error: 'Failed to resolve public URL' };

  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString();
  const { error: insErr } = await admin.from('statuses').insert({
    user_id: persona.id,
    media_url: mediaUrl,
    media_type: 'image',
    text_content: text,
    caption: text,
    age_tier: 'adult',
    expires_at: expiresAt,
  });

  if (insErr) {
    // Fallback if live table doesn't have text_content column
    const { error: retryErr } = await admin.from('statuses').insert({
      user_id: persona.id,
      media_url: mediaUrl,
      media_type: 'image',
      age_tier: 'adult',
      expires_at: expiresAt,
    });
    if (retryErr) {
      return { ok: false, error: retryErr.message };
    }
  }

  return { ok: true, mediaUrl };
}
