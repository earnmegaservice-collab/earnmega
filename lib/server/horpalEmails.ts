// Unified HorPal email dispatcher:
// 1. Primary: Gmail SMTP via lib/gmailSmtp.ts (horpalservice@gmail.com)
// 2. Fallback: Resend API if RESEND_API_KEY is configured and SMTP fails.
// All calls are non-blocking and wrapped in try/catch so email hiccups never break checkout/APIs.

import { Resend } from 'resend';
import { sendGmailSmtp } from '@/lib/gmailSmtp';

export const FOUNDER_ALERT_EMAIL = 'horpalservice@gmail.com';
export const PUBLIC_SITE_ORIGIN = 'https://horpal.com';

function esc(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function waLink(phone?: string | null): string | null {
  if (!phone) return null;
  const digits = String(phone).replace(/[^\d]/g, '');
  return digits.length >= 7 ? `https://wa.me/${digits}` : null;
}

function darkGoldFrame(title: string, badge: string, bodyHtml: string): string {
  return `
  <!doctype html>
  <html>
    <body style="margin:0;padding:24px;background:#050508;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Arial,sans-serif;color:#f5f5f7;">
      <table width="100%" cellpadding="0" cellspacing="0" style="max-width:640px;margin:0 auto;background:#0B0B12;border:1px solid rgba(232,189,84,0.38);border-radius:20px;overflow:hidden;">
        <tr>
          <td style="padding:26px 28px;background:linear-gradient(135deg,#12121d 0%,#09090f 100%);border-bottom:1px solid rgba(232,189,84,0.22);">
            <div style="display:inline-block;padding:4px 12px;border-radius:999px;background:rgba(232,189,84,0.16);border:1px solid rgba(232,189,84,0.45);color:#F6E3A1;font-size:11px;font-weight:700;letter-spacing:1.2px;text-transform:uppercase;">
              ${esc(badge)}
            </div>
            <h1 style="margin:12px 0 0;font-size:22px;line-height:1.25;color:#ffffff;font-weight:800;">
              ${esc(title)}
            </h1>
          </td>
        </tr>
        <tr>
          <td style="padding:26px 28px;font-size:14px;line-height:1.65;color:#d4d4d8;">
            ${bodyHtml}
          </td>
        </tr>
        <tr>
          <td style="padding:18px 28px;border-top:1px solid rgba(255,255,255,0.08);background:#07070c;font-size:11px;color:#71717a;text-align:center;">
            HorPal Official Command • <a href="${PUBLIC_SITE_ORIGIN}" style="color:#E8BD54;text-decoration:none;">horpal.com</a> • Support: horpalservice@gmail.com
          </td>
        </tr>
      </table>
    </body>
  </html>`;
}

export async function sendHorpalEmail(params: {
  to: string | string[];
  subject: string;
  html: string;
  text?: string;
  replyTo?: string;
}): Promise<{ sent: boolean; provider: 'gmail_smtp' | 'resend' | 'none'; error?: string }> {
  try {
    const smtpRes = await sendGmailSmtp({
      to: params.to,
      subject: params.subject,
      html: params.html,
      text: params.text,
      replyTo: params.replyTo,
    });
    if (smtpRes.sent) {
      return { sent: true, provider: 'gmail_smtp' };
    }
  } catch (err) {
    console.warn('[horpalEmails] Gmail SMTP failed, trying Resend fallback:', err);
  }

  const resendKey =
    process.env.RESEND_API_KEY ||
    process.env.RESEND_API_KEY_MAIN ||
    process.env.RESEND_API_KEY_AFFILIATE ||
    '';

  if (resendKey) {
    try {
      const resend = new Resend(resendKey);
      const from = process.env.RESEND_FROM_EMAIL || 'HorPal Concierge <onboarding@resend.dev>';
      const toList = Array.isArray(params.to) ? params.to : [params.to];
      await resend.emails.send({
        from,
        to: toList,
        subject: params.subject,
        html: params.html,
        text: params.text,
        replyTo: params.replyTo || FOUNDER_ALERT_EMAIL,
      });
      return { sent: true, provider: 'resend' };
    } catch (err: any) {
      console.warn('[horpalEmails] Resend fallback failed:', err?.message || err);
      return { sent: false, provider: 'none', error: err?.message || 'Resend failed' };
    }
  }

  return { sent: false, provider: 'none', error: 'No email transport succeeded' };
}

export async function sendProviderApplicationEmails(app: {
  id: string;
  service_title: string;
  track: string;
  full_name: string;
  email: string;
  phone_whatsapp: string;
  gender: string;
  country_name: string;
  city: string;
  years_experience: number;
  bio: string;
  portfolio_or_id_url?: string | null;
  service_specific_answers: Record<string, any>;
}) {
  const wa = waLink(app.phone_whatsapp);
  const answersHtml = Object.entries(app.service_specific_answers || {})
    .map(
      ([k, v]) =>
        `<tr><td style="padding:8px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#a1a1aa;font-size:12px;">${esc(
          k.replace(/_/g, ' ')
        )}</td><td style="padding:8px 10px;border-bottom:1px solid rgba(255,255,255,0.08);color:#fff;font-size:13px;font-weight:600;">${esc(
          Array.isArray(v) ? v.join(', ') : v
        )}</td></tr>`
    )
    .join('');

  const founderHtml = darkGoldFrame(
    `New Specialist Application: ${app.full_name}`,
    `PILLAR 4 • PRO APPLICATION`,
    `
    <p style="margin:0 0 16px;">A new specialist applied to join <strong style="color:#E8BD54;">${esc(
      app.service_title
    )}</strong> (${esc(app.track.toUpperCase())}).</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#07070c;border:1px solid rgba(255,255,255,0.1);border-radius:12px;margin-bottom:18px;">
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Name</td><td style="padding:8px 10px;color:#fff;font-weight:700;">${esc(app.full_name)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Email</td><td style="padding:8px 10px;color:#fff;">${esc(app.email)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">WhatsApp</td><td style="padding:8px 10px;color:#34d399;">${esc(app.phone_whatsapp)} ${wa ? `(<a href="${wa}" style="color:#34d399;">Open WhatsApp →</a>)` : ''}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Gender</td><td style="padding:8px 10px;color:#fff;">${esc(app.gender)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Location</td><td style="padding:8px 10px;color:#fff;">${esc(app.city)}, ${esc(app.country_name)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Experience</td><td style="padding:8px 10px;color:#fff;">${esc(app.years_experience)} years</td></tr>
      ${app.portfolio_or_id_url ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Portfolio / ID</td><td style="padding:8px 10px;"><a href="${esc(app.portfolio_or_id_url)}" style="color:#E8BD54;">View Link →</a></td></tr>` : ''}
    </table>
    <p style="margin:0 0 8px;color:#E8BD54;font-weight:700;font-size:12px;text-transform:uppercase;">Bio</p>
    <p style="margin:0 0 18px;padding:12px;background:#07070c;border-radius:10px;color:#e4e4e7;">${esc(app.bio)}</p>
    ${answersHtml ? `<p style="margin:0 0 8px;color:#E8BD54;font-weight:700;font-size:12px;text-transform:uppercase;">Service-Specific Answers</p><table width="100%" cellpadding="0" cellspacing="0" style="background:#07070c;border:1px solid rgba(255,255,255,0.1);border-radius:12px;margin-bottom:20px;">${answersHtml}</table>` : ''}
    <div style="text-align:center;">
      <a href="${PUBLIC_SITE_ORIGIN}/geemings-command-x9v2" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">Review &amp; Approve in Admin →</a>
    </div>
    `
  );

  const applicantHtml = darkGoldFrame(
    `Application Received — ${app.service_title}`,
    `HORPAL SERVICES • PRO VETTING`,
    `
    <p>Hi <strong>${esc(app.full_name)}</strong>,</p>
    <p>Thank you for applying to become a verified specialist for <strong style="color:#E8BD54;">${esc(app.service_title)}</strong> on HorPal Services.</p>
    <p>Our team personally reviews every application to protect client trust and specialist quality. We will reach out via email or WhatsApp (<strong>${esc(app.phone_whatsapp)}</strong>) once your review is complete.</p>
    <p style="color:#a1a1aa;font-size:12px;">Reference ID: ${esc(app.id)}</p>
    `
  );

  await Promise.allSettled([
    sendHorpalEmail({
      to: FOUNDER_ALERT_EMAIL,
      subject: `[HorPal Pro App] ${app.full_name} — ${app.service_title} (${app.country_name})`,
      html: founderHtml,
      replyTo: app.email,
    }),
    sendHorpalEmail({
      to: app.email,
      subject: `HorPal Services — Your Pro Application for ${app.service_title} is Received`,
      html: applicantHtml,
    }),
  ]);
}

export async function sendProviderApprovedEmail(params: {
  email: string;
  fullName: string;
  serviceTitles: string[];
}) {
  const html = darkGoldFrame(
    `Welcome to HorPal Verified Specialists!`,
    `APPROVED SPECIALIST`,
    `
    <p>Congratulations <strong>${esc(params.fullName)}</strong>! 🎉</p>
    <p>Your HorPal Services specialist profile has been <strong style="color:#34d399;">APPROVED &amp; PUBLISHED LIVE</strong> for:</p>
    <ul style="color:#F6E3A1;font-weight:700;">
      ${params.serviceTitles.map((t) => `<li>${esc(t)}</li>`).join('')}
    </ul>
    <p>Whenever a paid client books your service and matches your location/preferences, our dispatch team will connect you immediately with the order brief and Safe-Handshake PINs.</p>
    <div style="text-align:center;margin-top:20px;">
      <a href="${PUBLIC_SITE_ORIGIN}/services" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">Visit HorPal Services →</a>
    </div>
    `
  );
  return sendHorpalEmail({
    to: params.email,
    subject: `🎉 Approved! You're now a HorPal Verified Specialist`,
    html,
  });
}

export async function sendPillar4OrderPaidIntakeEmails(order: {
  order_code: string;
  service_title: string;
  package_tier: string;
  booking_frequency: string;
  track: string;
  total_ghs: number;
  customer_name?: string | null;
  customer_email: string;
  contact_phone_whatsapp?: string | null;
  contact_channel?: string | null;
  service_country_name?: string | null;
  service_city?: string | null;
  preferred_gender: string;
  preferred_date?: string | null;
  preferred_time_slot?: string | null;
  preferred_start_date?: string | null;
  preferred_time_window?: string | null;
  street_address?: string | null;
  exact_address?: string | null;
  digital_address_or_landmark?: string | null;
  landmark_notes?: string | null;
  arrival_instructions?: string | null;
  emergency_contact?: string | null;
  reference_links?: string | null;
  project_notes?: string | null;
  match_preferences?: Record<string, any> | null;
  selected_addons?: Array<{ label?: string; price_ghs?: number }> | null;
  match_score?: number | null;
  is_gift_or_family_booking?: boolean;
  recipient_name?: string | null;
  recipient_phone?: string | null;
  gift_note?: string | null;
  start_pin?: string | null;
  completion_pin?: string | null;
}) {
  const wa = waLink(order.contact_phone_whatsapp);
  const resolvedAddress = order.exact_address || order.street_address || null;
  const resolvedLandmark = order.landmark_notes || order.digital_address_or_landmark || null;
  const resolvedStartDate = order.preferred_start_date || order.preferred_date || 'Flexible';
  const resolvedTimeWindow = order.preferred_time_window || order.preferred_time_slot || '';
  const prefs = order.match_preferences && typeof order.match_preferences === 'object' ? order.match_preferences : null;
  const prefLines: string[] = [];
  if (prefs) {
    if (prefs.preferred_gender) prefLines.push(`Gender: ${String(prefs.preferred_gender)}`);
    if (prefs.preferred_age_range) prefLines.push(`Age: ${String(prefs.preferred_age_range)}`);
    if (prefs.service_arrangement_label) prefLines.push(`Arrangement: ${String(prefs.service_arrangement_label)}`);
    if (prefs.experience_level) prefLines.push(`Experience: ${String(prefs.experience_level)}`);
    if (prefs.property_type) prefLines.push(`Property: ${String(prefs.property_type)}`);
    if (prefs.turnaround_speed) prefLines.push(`Turnaround: ${String(prefs.turnaround_speed)}`);
    if (Array.isArray(prefs.preferred_languages) && prefs.preferred_languages.length > 0) {
      prefLines.push(`Languages: ${prefs.preferred_languages.join(', ')}`);
    }
    if (Array.isArray(prefs.special_duties) && prefs.special_duties.length > 0) {
      prefLines.push(`Duties/Needs: ${prefs.special_duties.join(', ')}`);
    }
  }
  const addonLines = Array.isArray(order.selected_addons)
    ? order.selected_addons.filter((a) => a && a.label).map((a) => `${a.label} (+GH₵ ${Number(a.price_ghs || 0)})`)
    : [];

  const customerHtml = darkGoldFrame(
    `Booking Confirmed — ${order.order_code}`,
    `HORPAL IRONCLAD ESCROW RECEIPT`,
    `
    <p>Hi <strong>${esc(order.customer_name || 'Valued Client')}</strong>, your payment of <strong style="color:#E8BD54;">GH₵ ${Number(order.total_ghs || 0).toFixed(2)}</strong> is confirmed and protected under HorPal Escrow Shield.</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#07070c;border:1px solid rgba(255,255,255,0.1);border-radius:12px;margin:16px 0;">
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Order Code</td><td style="padding:8px 12px;color:#F6E3A1;font-weight:800;">${esc(order.order_code)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Service</td><td style="padding:8px 12px;color:#fff;font-weight:700;">${esc(order.service_title)} (${esc(order.package_tier.toUpperCase())})</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Match Score</td><td style="padding:8px 12px;color:#34d399;font-weight:800;">${esc(order.match_score || 100)}% Match Locked</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Location</td><td style="padding:8px 12px;color:#fff;">${esc(order.service_city || 'Remote')}, ${esc(order.service_country_name || 'Worldwide')}</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Schedule</td><td style="padding:8px 12px;color:#fff;">${esc(resolvedStartDate)} ${esc(resolvedTimeWindow)}</td></tr>
      ${resolvedAddress ? `<tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Dispatch Address</td><td style="padding:8px 12px;color:#fff;">${esc(resolvedAddress)}</td></tr>` : ''}
      ${prefLines.length > 0 ? `<tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Preferences</td><td style="padding:8px 12px;color:#d4d4d8;font-size:12px;">${esc(prefLines.join(' • '))}</td></tr>` : ''}
      ${addonLines.length > 0 ? `<tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Power Add-Ons</td><td style="padding:8px 12px;color:#F6E3A1;font-size:12px;">${esc(addonLines.join(', '))}</td></tr>` : ''}
    </table>
    <div style="padding:16px;border-radius:14px;background:rgba(232,189,84,0.12);border:1px solid rgba(232,189,84,0.45);text-align:center;margin:18px 0;">
      <div style="font-size:11px;font-weight:700;color:#F6E3A1;text-transform:uppercase;letter-spacing:1.2px;margin-bottom:8px;">Your 4-Digit Safe-Handshake PINs</div>
      <div style="font-size:20px;font-weight:900;color:#fff;letter-spacing:3px;">
        START: <span style="color:#E8BD54;">${esc(order.start_pin || '----')}</span> &nbsp;|&nbsp; COMPLETE: <span style="color:#34d399;">${esc(order.completion_pin || '----')}</span>
      </div>
      <p style="margin:8px 0 0;font-size:11px;color:#d4d4d8;">Only share your PIN with your specialist upon verified arrival / milestone delivery to release Escrow.</p>
    </div>
    <div style="text-align:center;">
      <a href="${PUBLIC_SITE_ORIGIN}/services/bookings" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">Track Your Order Live →</a>
    </div>
    `
  );

  const founderHtml = darkGoldFrame(
    `PAID ORDER READY TO DISPATCH — ${order.order_code}`,
    `GH₵ ${Number(order.total_ghs || 0).toFixed(2)} PAID`,
    `
    <p><strong style="color:#34d399;">New paid Pillar 4 booking!</strong> Customer preferences &amp; dispatch details are submitted and ready for specialist assignment.</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#07070c;border:1px solid rgba(255,255,255,0.1);border-radius:12px;margin:14px 0;">
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Order Code</td><td style="padding:8px 10px;color:#F6E3A1;font-weight:800;">${esc(order.order_code)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Service</td><td style="padding:8px 10px;color:#fff;font-weight:700;">${esc(order.service_title)} (${esc(order.package_tier.toUpperCase())})</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Customer</td><td style="padding:8px 10px;color:#fff;">${esc(order.customer_name || '')} (${esc(order.customer_email)})</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Contact</td><td style="padding:8px 10px;color:#34d399;">${esc(order.contact_phone_whatsapp)} (${esc(order.contact_channel)}) ${wa ? `<a href="${wa}" style="color:#34d399;">WhatsApp →</a>` : ''}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Pref Gender</td><td style="padding:8px 10px;color:#F6E3A1;font-weight:700;">${esc(order.preferred_gender.toUpperCase())}</td></tr>
      ${prefLines.length > 0 ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Match Prefs</td><td style="padding:8px 10px;color:#F6E3A1;font-size:12px;">${esc(prefLines.join(' | '))}</td></tr>` : ''}
      ${addonLines.length > 0 ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Add-Ons</td><td style="padding:8px 10px;color:#34d399;font-size:12px;">${esc(addonLines.join(', '))}</td></tr>` : ''}
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Location</td><td style="padding:8px 10px;color:#fff;">${esc(order.service_city || 'Remote')}, ${esc(order.service_country_name || 'Worldwide')}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Schedule</td><td style="padding:8px 10px;color:#fff;">${esc(resolvedStartDate)} ${esc(resolvedTimeWindow)}</td></tr>
      ${resolvedAddress ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Exact Address</td><td style="padding:8px 10px;color:#fff;font-weight:700;">${esc(resolvedAddress)}</td></tr>` : ''}
      ${resolvedLandmark ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Landmark / GPS</td><td style="padding:8px 10px;color:#fff;">${esc(resolvedLandmark)}</td></tr>` : ''}
      ${order.arrival_instructions ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Gate / Arrival</td><td style="padding:8px 10px;color:#fff;">${esc(order.arrival_instructions)}</td></tr>` : ''}
      ${order.emergency_contact ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Emergency Phone</td><td style="padding:8px 10px;color:#fff;">${esc(order.emergency_contact)}</td></tr>` : ''}
      ${order.reference_links ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Reference Links</td><td style="padding:8px 10px;color:#fff;">${esc(order.reference_links)}</td></tr>` : ''}
      ${order.project_notes ? `<tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Custom Brief</td><td style="padding:8px 10px;color:#fff;">${esc(order.project_notes)}</td></tr>` : ''}
      ${order.is_gift_or_family_booking ? `<tr><td style="padding:8px 10px;color:#E8BD54;font-size:12px;">Gift / Family</td><td style="padding:8px 10px;color:#F6E3A1;">${esc(order.recipient_name)} — ${esc(order.recipient_phone)} (${esc(order.gift_note)})</td></tr>` : ''}
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Safe PINs</td><td style="padding:8px 10px;color:#fff;font-weight:800;">Start: ${esc(order.start_pin)} / Complete: ${esc(order.completion_pin)}</td></tr>
    </table>
    <div style="text-align:center;">
      <a href="${PUBLIC_SITE_ORIGIN}/geemings-command-x9v2" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">Assign Specialist in Admin →</a>
    </div>
    `
  );

  await Promise.allSettled([
    sendHorpalEmail({
      to: order.customer_email,
      subject: `✅ Confirmed: ${order.order_code} — ${order.service_title} (Safe-Handshake PINs Inside)`,
      html: customerHtml,
    }),
    sendHorpalEmail({
      to: FOUNDER_ALERT_EMAIL,
      subject: `[PAID ORDER] ${order.order_code} — GH₵ ${order.total_ghs.toFixed(2)} — ${order.service_title}`,
      html: founderHtml,
      replyTo: order.customer_email,
    }),
  ]);
}

export async function sendPillar4ProAssignedEmail(params: {
  customerEmail: string;
  customerName?: string | null;
  orderCode: string;
  serviceTitle: string;
  providerName: string;
  providerTitle: string;
  startPin?: string | null;
  completionPin?: string | null;
}) {
  const html = darkGoldFrame(
    `Specialist Assigned to ${params.orderCode}`,
    `SPECIALIST MATCHED`,
    `
    <p>Great news <strong>${esc(params.customerName || 'Valued Client')}</strong>!</p>
    <p>HorPal has assigned a vetted specialist to your <strong style="color:#E8BD54;">${esc(params.serviceTitle)}</strong> booking:</p>
    <div style="padding:14px 16px;border-radius:12px;background:#07070c;border:1px solid rgba(232,189,84,0.35);margin:14px 0;">
      <div style="font-size:17px;font-weight:800;color:#fff;">${esc(params.providerName)}</div>
      <div style="font-size:12px;color:#E8BD54;">${esc(params.providerTitle)}</div>
    </div>
    <p>Safe-Handshake PINs: <strong>START ${esc(params.startPin || '')}</strong> • <strong>COMPLETE ${esc(params.completionPin || '')}</strong></p>
    <div style="text-align:center;margin-top:18px;">
      <a href="${PUBLIC_SITE_ORIGIN}/services?tab=bookings" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">Open Order Chat &amp; WhatsApp →</a>
    </div>
    `
  );
  return sendHorpalEmail({
    to: params.customerEmail,
    subject: `✨ Specialist Assigned: ${params.providerName} for ${params.orderCode}`,
    html,
  });
}

export async function sendPillar4RematchAlertEmail(params: {
  orderCode: string;
  serviceTitle: string;
  customerEmail: string;
  reason: string;
}) {
  const html = darkGoldFrame(
    `URGENT: Free Re-Match Requested — ${params.orderCode}`,
    `GUARANTEE ALERT`,
    `
    <p>A customer invoked the <strong>HorPal Free Re-Match Guarantee</strong> for <strong>${esc(params.orderCode)}</strong> (${esc(params.serviceTitle)}).</p>
    <p><strong>Customer Email:</strong> ${esc(params.customerEmail)}</p>
    <p><strong>Reason:</strong> ${esc(params.reason)}</p>
    <div style="text-align:center;margin-top:18px;">
      <a href="${PUBLIC_SITE_ORIGIN}/geemings-command-x9v2" style="display:inline-block;padding:12px 24px;border-radius:999px;background:#ef4444;color:#fff;font-weight:800;text-decoration:none;">Resolve in Admin →</a>
    </div>
    `
  );
  return sendHorpalEmail({
    to: FOUNDER_ALERT_EMAIL,
    subject: `[URGENT RE-MATCH] ${params.orderCode} — ${params.serviceTitle}`,
    html,
    replyTo: params.customerEmail,
  });
}

export async function sendPillar4CustomQuoteAlertEmail(quote: {
  full_name: string;
  email: string;
  phone_whatsapp: string;
  country_name?: string | null;
  service_summary: string;
  budget_range?: string | null;
}) {
  const wa = waLink(quote.phone_whatsapp);
  const html = darkGoldFrame(
    `New Corporate / VIP Custom Quote`,
    `PILLAR 4 • CUSTOM QUOTE`,
    `
    <p><strong>Name:</strong> ${esc(quote.full_name)}</p>
    <p><strong>Email:</strong> ${esc(quote.email)}</p>
    <p><strong>WhatsApp:</strong> ${esc(quote.phone_whatsapp)} ${wa ? `<a href="${wa}" style="color:#34d399;">Open WhatsApp →</a>` : ''}</p>
    <p><strong>Country:</strong> ${esc(quote.country_name || 'Global')}</p>
    <p><strong>Budget:</strong> ${esc(quote.budget_range || 'Not specified')}</p>
    <p><strong>Summary:</strong><br/>${esc(quote.service_summary)}</p>
    `
  );
  return sendHorpalEmail({
    to: FOUNDER_ALERT_EMAIL,
    subject: `[VIP Quote] ${quote.full_name} — ${quote.budget_range || 'Custom'}`,
    html,
    replyTo: quote.email,
  });
}

export async function sendCreatorBountyClaimEmails(claim: {
  id: string;
  creator_code: string;
  creator_handle: string;
  creator_email: string;
  creator_name: string;
  phone_whatsapp?: string | null;
  platform: string;
  video_url: string;
  reported_views: number;
  reported_likes: number;
  reported_comments: number;
  milestone_tier: string;
  reward_amount_ghs: number;
  fraud_flags: string[];
}) {
  const wa = waLink(claim.phone_whatsapp);
  const flagsText =
    claim.fraud_flags.length > 0 ? claim.fraud_flags.join(', ') : 'CLEAN (Zero Flags)';

  const founderHtml = darkGoldFrame(
    `Creator Bounty Claim — ${claim.creator_code}`,
    `GH₵ ${claim.reward_amount_ghs.toLocaleString()} CHALLENGE`,
    `
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#07070c;border:1px solid rgba(255,255,255,0.1);border-radius:12px;margin-bottom:16px;">
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Creator</td><td style="padding:8px 10px;color:#fff;font-weight:700;">${esc(claim.creator_name)} (${esc(claim.creator_handle)})</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Code</td><td style="padding:8px 10px;color:#F6E3A1;font-weight:800;">${esc(claim.creator_code)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">WhatsApp</td><td style="padding:8px 10px;color:#34d399;">${esc(claim.phone_whatsapp || 'N/A')} ${wa ? `<a href="${wa}" style="color:#34d399;">WhatsApp →</a>` : ''}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Platform</td><td style="padding:8px 10px;color:#fff;text-transform:uppercase;">${esc(claim.platform)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Video URL</td><td style="padding:8px 10px;"><a href="${esc(claim.video_url)}" style="color:#E8BD54;">Watch Video →</a></td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Metrics</td><td style="padding:8px 10px;color:#fff;">${claim.reported_views.toLocaleString()} views • ${claim.reported_likes.toLocaleString()} likes • ${claim.reported_comments.toLocaleString()} comments</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Tier</td><td style="padding:8px 10px;color:#F6E3A1;">${esc(claim.milestone_tier)}</td></tr>
      <tr><td style="padding:8px 10px;color:#a1a1aa;font-size:12px;">Fraud Check</td><td style="padding:8px 10px;color:${claim.fraud_flags.length ? '#fb7185' : '#34d399'};font-weight:800;">${esc(flagsText)}</td></tr>
    </table>
    <div style="text-align:center;">
      <a href="${PUBLIC_SITE_ORIGIN}/geemings-command-x9v2" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">Audit Proof in Admin →</a>
    </div>
    `
  );

  const creatorHtml = darkGoldFrame(
    `Claim Received — 48–72h Audit Started`,
    `HORPAL CREATOR BOUNTY`,
    `
    <p>Hi <strong>${esc(claim.creator_name)}</strong>,</p>
    <p>We received your viral video claim (<strong style="color:#E8BD54;">${claim.reported_views.toLocaleString()} views</strong> on ${esc(claim.platform.toUpperCase())}) linked to Creator Code <strong>${esc(claim.creator_code)}</strong>.</p>
    <p>Our audit team checks organic authenticity and analytics ownership proof within <strong>48–72 hours</strong>. Keep your video public and your code visible in the caption or pinned comment.</p>
    <p style="font-size:12px;color:#a1a1aa;">Claim ID: ${esc(claim.id)}</p>
    `
  );

  await Promise.allSettled([
    sendHorpalEmail({
      to: FOUNDER_ALERT_EMAIL,
      subject: `[BOUNTY CLAIM] ${claim.reported_views.toLocaleString()} views — ${claim.creator_handle} (${flagsText})`,
      html: founderHtml,
      replyTo: claim.creator_email,
    }),
    sendHorpalEmail({
      to: claim.creator_email,
      subject: `🎬 HorPal Bounty Claim Received — 48–72h Audit Started (${claim.creator_code})`,
      html: creatorHtml,
    }),
  ]);
}

export async function sendCreatorBountyStatusEmail(params: {
  email: string;
  creatorCode: string;
  status: string;
  rewardGhs: number;
  payoutReference?: string | null;
  adminNotes?: string | null;
}) {
  const statusLabel = params.status.replace(/_/g, ' ').toUpperCase();
  const html = darkGoldFrame(
    `Bounty Claim Update: ${statusLabel}`,
    `HORPAL GH₵ 20,000 CHALLENGE`,
    `
    <p>Your Creator Bounty claim (Code: <strong style="color:#E8BD54;">${esc(params.creatorCode)}</strong>) has been updated to <strong style="color:#fff;">${esc(statusLabel)}</strong>.</p>
    ${params.status === 'paid' ? `<p style="color:#34d399;font-weight:700;">💰 Payout Sent: GH₵ ${params.rewardGhs.toLocaleString()} (Ref: ${esc(params.payoutReference || 'Confirmed')})</p>` : ''}
    ${params.adminNotes ? `<p><strong>Audit Note:</strong> ${esc(params.adminNotes)}</p>` : ''}
    <div style="text-align:center;margin-top:18px;">
      <a href="${PUBLIC_SITE_ORIGIN}/creator-bounty" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">View Bounty Tracker →</a>
    </div>
    `
  );
  return sendHorpalEmail({
    to: params.email,
    subject: `🎬 HorPal Creator Bounty Update: ${statusLabel}`,
    html,
  });
}

export async function sendSuspensionAppealEmail(params: {
  appealId: string;
  userId: string;
  fullName: string;
  userEmail: string;
  pillarKey: string;
  pillarLabel: string;
  suspensionReason: string;
  appealMessage: string;
}) {
  const html = darkGoldFrame(
    `Suspension Appeal — ${params.pillarLabel}`,
    `SUSPENSION APPEAL • REVIEW REQUIRED`,
    `
    <p style="margin:0 0 14px;">A suspended HorPal member submitted an access appeal:</p>
    <table width="100%" cellpadding="0" cellspacing="0" style="background:#07070c;border:1px solid rgba(244,63,94,0.35);border-radius:12px;margin-bottom:18px;">
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Member Name</td><td style="padding:8px 12px;color:#fff;font-weight:700;">${esc(params.fullName)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Account Email</td><td style="padding:8px 12px;color:#fbbf24;font-weight:700;">${esc(params.userEmail)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">User ID</td><td style="padding:8px 12px;color:#cbd5e1;font-family:monospace;font-size:12px;">${esc(params.userId)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Suspended Pillar</td><td style="padding:8px 12px;color:#fca5a5;font-weight:800;">${esc(params.pillarLabel)} (${esc(params.pillarKey)})</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Original Reason</td><td style="padding:8px 12px;color:#e4e4e7;">${esc(params.suspensionReason)}</td></tr>
      <tr><td style="padding:8px 12px;color:#a1a1aa;font-size:12px;">Appeal ID</td><td style="padding:8px 12px;color:#94a3b8;font-family:monospace;font-size:11px;">${esc(params.appealId)}</td></tr>
    </table>
    <p style="margin:0 0 8px;color:#E8BD54;font-weight:700;font-size:12px;text-transform:uppercase;">User Appeal Explanation</p>
    <div style="margin:0 0 20px;padding:14px;background:#07070c;border-left:4px solid #E8BD54;border-radius:10px;color:#ffffff;white-space:pre-wrap;line-height:1.6;">${esc(params.appealMessage)}</div>
    <div style="text-align:center;">
      <a href="${PUBLIC_SITE_ORIGIN}/geemings-command-x9v2" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#F6E3A1,#E8BD54);color:#000;font-weight:800;text-decoration:none;">Review &amp; Approve in Admin Control →</a>
    </div>
    `
  );

  return sendHorpalEmail({
    to: FOUNDER_ALERT_EMAIL,
    subject: `📩 [HorPal Suspension Appeal] ${params.fullName} — ${params.pillarLabel}`,
    html,
    replyTo: params.userEmail,
    text: `HorPal Suspension Appeal\nName: ${params.fullName}\nEmail: ${params.userEmail}\nUser ID: ${params.userId}\nPillar: ${params.pillarLabel}\nReason: ${params.suspensionReason}\n\nAppeal:\n${params.appealMessage}`,
  });
}

export async function sendAppealApprovedEmail(params: {
  email: string;
  fullName: string;
  pillarLabel: string;
  adminNotes?: string | null;
}) {
  const html = darkGoldFrame(
    `Your HorPal Access Has Been Restored`,
    `APPEAL APPROVED`,
    `
    <p>Hi <strong>${esc(params.fullName)}</strong>,</p>
    <p>Good news! Our review team has approved your appeal and restored your access to <strong style="color:#34d399;">${esc(params.pillarLabel)}</strong>.</p>
    ${params.adminNotes ? `<p><strong>Review Team Note:</strong> ${esc(params.adminNotes)}</p>` : ''}
    <div style="text-align:center;margin-top:18px;">
      <a href="${PUBLIC_SITE_ORIGIN}" style="display:inline-block;padding:12px 24px;border-radius:999px;background:linear-gradient(90deg,#34d399,#10b981);color:#000;font-weight:800;text-decoration:none;">Open HorPal Now →</a>
    </div>
    `
  );
  return sendHorpalEmail({
    to: params.email,
    subject: `✅ HorPal Appeal Approved — Access Restored (${params.pillarLabel})`,
    html,
  });
}

