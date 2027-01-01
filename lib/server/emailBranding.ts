// Branded obsidian-and-gold HTML email renderer for HorPal official messages.

function escapeHtml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface HorPalEmailTemplateOptions {
  title: string;
  body: string;
  firstName?: string | null;
  badge?: string;
  ctaLabel?: string | null;
  ctaUrl?: string | null;
  footerNote?: string;
}

export function interpolateFirstName(text: string, firstName?: string | null): string {
  const safeName = (firstName || '').trim() || 'there';
  return String(text || '').replace(/\{\{\s*first_name\s*\}\}/gi, safeName);
}

export function renderHorPalEmailHtml(opts: HorPalEmailTemplateOptions): string {
  const badge = escapeHtml(opts.badge || 'HORPAL OFFICIAL');
  const title = escapeHtml(interpolateFirstName(opts.title, opts.firstName));
  const rawBody = interpolateFirstName(opts.body, opts.firstName);
  const bodyHtml = escapeHtml(rawBody).replace(/\r?\n/g, '<br/>');
  const ctaLabel = opts.ctaLabel ? escapeHtml(opts.ctaLabel.trim()) : '';
  const ctaUrl = opts.ctaUrl ? String(opts.ctaUrl).trim() : '';
  const safeCtaUrl = /^https?:\/\//i.test(ctaUrl)
    ? escapeHtml(ctaUrl)
    : ctaUrl.startsWith('/')
    ? escapeHtml(`https://www.horpal.com${ctaUrl}`)
    : '';

  const ctaBlock =
    ctaLabel && safeCtaUrl
      ? `<div style="text-align:center;margin:28px 0 8px;">
          <a href="${safeCtaUrl}" style="display:inline-block;background:linear-gradient(135deg,#F6E3A1 0%,#E8BD54 55%,#C8962E 100%);color:#050507;font-weight:900;font-size:14px;text-decoration:none;padding:14px 28px;border-radius:12px;letter-spacing:0.02em;">
            ${ctaLabel}
          </a>
        </div>`
      : '';

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width,initial-scale=1" />
  <title>${title}</title>
</head>
<body style="margin:0;padding:0;background-color:#050507;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#f8fafc;">
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#050507;padding:28px 12px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#0b0c12;border:1px solid #d4a644;border-radius:20px;overflow:hidden;box-shadow:0 20px 50px rgba(0,0,0,0.65);">
          <tr>
            <td style="background:linear-gradient(135deg,#171308 0%,#0f172a 60%,#071512 100%);padding:30px 26px;text-align:center;border-bottom:1px solid rgba(232,189,84,0.3);">
              <div style="display:inline-block;padding:5px 14px;border-radius:999px;background:rgba(232,189,84,0.16);border:1px solid rgba(232,189,84,0.5);color:#F6E3A1;font-size:10px;font-weight:900;letter-spacing:0.16em;text-transform:uppercase;margin-bottom:12px;">
                ${badge}
              </div>
              <h1 style="margin:0;font-size:22px;line-height:1.25;font-weight:900;color:#ffffff;">
                ${title}
              </h1>
            </td>
          </tr>
          <tr>
            <td style="padding:28px 26px;font-size:15px;line-height:1.68;color:#e2e8f0;">
              ${bodyHtml}
              ${ctaBlock}
            </td>
          </tr>
          <tr>
            <td style="background-color:#040508;padding:18px 24px;text-align:center;font-size:12px;line-height:1.6;color:#94a3b8;border-top:1px solid rgba(232,189,84,0.2);">
              <div style="font-weight:800;color:#E8BD54;margin-bottom:3px;">HorPal Official</div>
              <div>Need help? Reply or email <a href="mailto:horpalservice@gmail.com" style="color:#38bdf8;text-decoration:none;font-weight:700;">horpalservice@gmail.com</a></div>
              ${opts.footerNote ? `<div style="margin-top:4px;font-size:11px;color:#64748b;">${escapeHtml(opts.footerNote)}</div>` : ''}
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}
